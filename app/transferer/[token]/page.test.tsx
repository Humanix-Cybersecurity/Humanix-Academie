// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La page de confirmation d'un rattachement dit à la personne ce qu'elle
// accepte avant qu'elle ne clique : l'espace rejoint, le rôle qu'elle y
// aura, ce qu'elle ne garde pas de l'espace quitté, et par où elle se
// reconnecte ensuite.

import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";

vi.mock("@/lib/db", async () => {
  const { base } = await import("@/lib/transfer-requests/base-factice");
  return { db: base.db };
});
vi.mock("@/lib/auth", async () => {
  const { base } = await import("@/lib/transfer-requests/base-factice");
  return {
    auth: async () => base.session(),
    getSignInPath: () => "/connexion",
  };
});
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/BoutonDeconnexion", () => ({ default: () => null }));
vi.mock("./TransferConfirmClient", () => ({
  default: ({ signInPath }: { signInPath: string }) => (
    <div data-testid="boutons" data-connexion={signInPath} />
  ),
}));

import { base } from "@/lib/transfer-requests/base-factice";
import TransferPage from "./page";

async function rendre(role: Role) {
  const societe = base.espace("Société");
  const ailleurs = base.espace("Ailleurs");
  const inviteur = base.compte(
    societe.id,
    "camille@entreprise.example",
    "ADMIN",
  );
  const cible = base.compte(
    ailleurs.id,
    "dominique@entreprise.example",
    "ADMIN",
  );
  await base.db.tenantTransferRequest.create({
    data: {
      requestedByUserId: inviteur.id,
      requestedByTenantId: societe.id,
      targetEmail: cible.email,
      role,
      token: "jeton",
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  base.connecter(cible.id);
  return renderToStaticMarkup(
    await TransferPage({ params: Promise.resolve({ token: "jeton" }) }),
  );
}

beforeEach(() => base.vider());

describe("page de confirmation d'un rattachement", () => {
  it.each([
    ["LEARNER", "Apprenant"],
    ["MANAGER", "Manager"],
    ["RSSI", "RSSI"],
    ["ADMIN", "Admin"],
  ] as Array<[Role, string]>)(
    "annonce le rôle de la demande : %s",
    async (role, libelle) => {
      const page = await rendre(role);

      expect(page).toContain(
        `Votre rôle dans cet espace sera <strong>${libelle}</strong>`,
      );
      expect(page).toContain('data-testid="boutons"');
    },
  );

  it("dit ce qui n'est pas conservé de l'espace quitté", async () => {
    const page = await rendre("LEARNER");

    expect(page).toContain("Vous quittez votre espace actuel");
    expect(page).toContain("ne sont pas conservés");
  });

  it("dit, avant le clic, que le compte repart d'un lien de connexion", async () => {
    const page = (await rendre("LEARNER")).replace(/&#x27;/g, "'");

    expect(page).toContain("Votre adresse de connexion reste la même");
    expect(page).toContain(
      "Votre mot de passe, vos clés d'accès et votre second facteur sont retirés",
    );
    expect(page).toContain("vos sessions se ferment");
    expect(page).toContain(
      "vous vous reconnectez par un lien envoyé à cette adresse",
    );
    // L'ancienne promesse, que le code ne tient plus.
    expect(page).not.toMatch(/identifiants restent les mêmes/);
  });

  it("donne aux boutons la page de connexion de l'instance", async () => {
    expect(await rendre("LEARNER")).toContain('data-connexion="/connexion"');
  });

  it("une fois le rattachement accepté, mène à la connexion, plus aux contenus", async () => {
    await rendre("LEARNER");
    const [demande] = base.demandesPour("dominique@entreprise.example");
    await base.db.tenantTransferRequest.updateMany({
      where: { id: demande.id, status: "PENDING" },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });

    const page = renderToStaticMarkup(
      await TransferPage({ params: Promise.resolve({ token: "jeton" }) }),
    ).replace(/&#x27;/g, "'");

    expect(page).toContain("Vous avez déjà accepté ce rattachement");
    expect(page).toContain(
      "reconnectez-vous par un lien envoyé à votre adresse",
    );
    expect(page).toContain('<a href="/connexion">Se connecter</a>');
    expect(page).not.toContain('href="/apprendre"');
  });
});
