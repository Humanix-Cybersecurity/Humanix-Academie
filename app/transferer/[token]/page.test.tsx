// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La page de confirmation d'un rattachement dit à la personne ce qu'elle
// accepte avant qu'elle ne clique : l'espace rejoint, le rôle qu'elle y
// aura, et ce qu'elle ne garde pas de l'espace quitté.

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
  default: () => <div data-testid="boutons" />,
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
});
