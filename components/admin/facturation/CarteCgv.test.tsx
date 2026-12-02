// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La carte « Conditions générales de vente » de /admin/billing : ce qu'elle
// dit du contrat avec CETTE organisation, et a qui elle propose d'accepter.
//
// La phrase de la case a cocher est un engagement contractuel : la carte
// l'affiche telle que lib/legal/contrat-sous-traitance.ts la compose, et
// telle que l'action la garde au journal d'audit.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Hors de Next, l'action serveur est remplacee par une coquille.
vi.mock("@/app/admin/billing/cgv-actions", () => ({
  accepterCgvEnVigueur: vi.fn(),
}));

import { phraseAcceptationCgv } from "@/lib/legal/contrat-sous-traitance";
import { CGV_VERSION, DOCUMENTS_LEGAUX } from "@/lib/legal/versions";
import CarteCgv from "./CarteCgv";

type Props = Parameters<typeof CarteCgv>[0];

const ABONNEE: Props["trace"] = {
  paymentProvider: "mollie",
  cgvVersion: null,
  cgvAcceptedAt: null,
  dpaSignedAt: null,
  dpaReference: null,
};

/** Le texte rendu, entites decodees et espaces replies. */
function rendre(surcharge: Partial<Props> = {}): string {
  return renderToStaticMarkup(
    <CarteCgv
      nomOrganisation="Entreprise Exemple"
      role="ADMIN"
      trace={ABONNEE}
      {...surcharge}
    />,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

const texte = (html: string) => html.replace(/<[^>]+>/g, "").trim();

describe("une organisation abonnee en ligne, sans acceptation enregistree", () => {
  it("le compte ADMIN voit la phrase exacte, une case obligatoire et un bouton", () => {
    const html = rendre();
    expect(texte(html)).toContain(phraseAcceptationCgv("Entreprise Exemple"));
    // L'ordre des attributs est celui de React : on lit la balise entiere.
    const caseACocher = /<input[^>]*name="accepte"[^>]*>/.exec(html)?.[0] ?? "";
    expect(caseACocher).toContain('type="checkbox"');
    expect(caseACocher).toContain("required");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Accepter les CGV</);
    expect(texte(html)).toContain(
      "Aucune acceptation de cette version n'est enregistrée pour Entreprise Exemple.",
    );
  });

  it("la case n'est jamais cochee d'avance", () => {
    expect(rendre()).not.toMatch(/checked/);
  });

  it("dit la version en vigueur et sa date, et mene au texte", () => {
    const html = rendre();
    expect(texte(html)).toContain(
      `version ${DOCUMENTS_LEGAUX.cgv.version} du ${DOCUMENTS_LEGAUX.cgv.date}`,
    );
    expect(html).toMatch(/<a[^>]*href="\/cgv"/);
  });

  it.each(["RSSI", "MANAGER", "SUPERADMIN", null])(
    "un compte %s ne voit pas la case : seul le compte ADMIN s'engage",
    (role) => {
      const html = rendre({ role });
      expect(html).not.toContain('name="accepte"');
      expect(html).not.toContain("<form");
      expect(texte(html)).toContain(
        "Seul un compte ADMIN de l'organisation peut accepter les CGV.",
      );
    },
  );

  it("une version anterieure acceptee est rappelee, et la case reste proposee", () => {
    const html = rendre({
      trace: {
        ...ABONNEE,
        cgvVersion: "1.0",
        cgvAcceptedAt: new Date("2026-08-17T10:00:00Z"),
      },
    });
    expect(texte(html)).toContain(
      "Version acceptée auparavant : 1.0, le 17/08/2026.",
    );
    expect(html).toContain('name="accepte"');
  });
});

describe("ce que la carte dit quand le contrat est prouve", () => {
  it("CGV en vigueur acceptees : la date et la version, plus de case", () => {
    const html = rendre({
      trace: {
        ...ABONNEE,
        cgvVersion: CGV_VERSION,
        cgvAcceptedAt: new Date("2026-10-01T08:00:00Z"),
      },
    });
    expect(texte(html)).toContain(
      `CGV acceptées en ligne le 01/10/2026, en version ${CGV_VERSION}.`,
    );
    expect(html).not.toContain("<form");
  });

  it("contrat signe hors du produit : la date et la reference notees par Humanix", () => {
    const html = rendre({
      trace: {
        ...ABONNEE,
        paymentProvider: null,
        dpaSignedAt: new Date("2026-08-17T00:00:00Z"),
        dpaReference: "DPA-2026-003",
      },
    });
    expect(texte(html)).toContain(
      "Contrat de sous-traitance signé le 17/08/2026 (référence : DPA-2026-003). Date enregistrée par Humanix.",
    );
    expect(html).not.toContain("<form");
  });
});

describe("une organisation qui n'a pas souscrit en ligne", () => {
  it("rien a accepter ici : le contrat se signe a part", () => {
    const html = rendre({ trace: { ...ABONNEE, paymentProvider: null } });
    expect(html).not.toContain("<form");
    expect(texte(html)).toContain(
      "Cette organisation n'a pas souscrit en ligne : son contrat de sous-traitance se signe à part, et Humanix en enregistre la date.",
    );
    expect(texte(html)).toContain(
      "Aucune signature n'est enregistrée à ce jour.",
    );
  });
});

describe("le retour de l'action", () => {
  it("acceptees : un message de confirmation", () => {
    const html = rendre({ retour: "acceptees" });
    expect(html).toMatch(/role="status"[^>]*>[^<]*CGV acceptées\./);
  });

  it("case non cochee : une alerte, et rien n'est dit enregistre", () => {
    const html = rendre({ retour: "a-cocher" });
    expect(html).toMatch(
      /role="alert"[^>]*>[^<]*Rien n'a été enregistré : la case d'acceptation n'était pas cochée\./,
    );
  });

  it("une valeur inconnue n'affiche rien", () => {
    const html = rendre({ retour: "<b>pirate</b>" });
    expect(html).not.toContain("pirate");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('role="status"');
  });
});

describe("la carte et l'action se repondent", () => {
  it("chaque retour de l'action a son message dans la carte", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const action = readFileSync(
      join(process.cwd(), "app/admin/billing/cgv-actions.ts"),
      "utf8",
    );
    const retours = [...action.matchAll(/retour\("([a-z-]+)"\)/g)].map(
      (m) => m[1],
    );
    expect([...new Set(retours)].sort()).toEqual([
      "a-cocher",
      "acceptees",
      "deja",
      "hors-ligne",
    ]);
    for (const retour of retours) {
      const html = rendre({ retour });
      expect(html, retour).toMatch(/role="(status|alert)"/);
    }
  });

  it("la page de facturation rend la carte et lui passe le retour", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const page = readFileSync(
      join(process.cwd(), "app/admin/billing/page.tsx"),
      "utf8",
    );
    expect(page).toContain("<CarteCgv");
    expect(page).toContain("retour={retourCgv}");
    expect(page).toContain("role={session.user.role}");
    expect(page).toMatch(/const \{ cgv: retourCgv \} = await searchParams/);
  });
});

describe("la carte ne recopie pas ce que les versions portent", () => {
  it("ni version ni date en dur dans le composant", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const source = readFileSync(
      join(process.cwd(), "components/admin/facturation/CarteCgv.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/\b1\.[01]\b/);
    expect(source).not.toContain("27/09/2026");
    expect(source).toContain("phraseAcceptationCgv(");
  });
});
