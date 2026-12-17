// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests de la couverture conformité (logique pure frameworkCoverage), en
// se concentrant sur Sapin II : statut par contrôle selon les métriques,
// contrôles documentaires, hors-périmètre, et math du % de couverture.
import { describe, it, expect } from "vitest";
import { frameworkCoverage } from "./coverage";
import type { GrcMetrics } from "@/lib/grc-metrics";
import type { PiecesOrganisation } from "./preuves";
import type { SuiviSaison } from "./saison-prescrite";

function metrics(overrides: Partial<GrcMetrics> = {}): GrcMetrics {
  return {
    tenantScore: 0,
    completionRate: 0,
    phishingReportRate: 0,
    totalUsers: 0,
    activeUsers: 0,
    totalEpisodes: 0,
    completedEpisodes: 0,
    certificatesCount: 0,
    marketplaceModulesActive: 0,
    modulesBySlug: {},
    modulesByCategory: {},
    prescribedSeasons: {},
    ...overrides,
  };
}

describe("frameworkCoverage - Sapin II", () => {
  const saison = (surcharge: Partial<SuiviSaison> = {}) => ({
    prescribedSeasons: {
      "sapin2-conformite": {
        title: "Anti-corruption (Sapin II)",
        active: true,
        targeted: true,
        people: 5,
        episodes: 6,
        completedEpisodes: 27,
        completionRate: 0.9,
        ...surcharge,
      },
    },
  });
  const statuts = (m: GrcMetrics) =>
    Object.fromEntries(
      frameworkCoverage("SAPIN2", m).controls.map((c) => [c.ref, c.status]),
    );
  const formation = (m: GrcMetrics) =>
    frameworkCoverage("SAPIN2", m).controls.find(
      (c) => c.ref === "art-17-II-6",
    )!;

  it("une cybersécurité parfaite ne prouve rien contre la corruption", () => {
    // Avant : quatre mesures couvertes et 100 %, sans un module
    // anti-corruption terminé, ni même au catalogue.
    const cov = frameworkCoverage(
      "SAPIN2",
      metrics({ tenantScore: 1, completionRate: 1, phishingReportRate: 1 }),
    );
    expect(cov.summary).toMatchObject({
      total: 4,
      assessed: 0,
      compliant: 0,
      coveragePct: 0,
    });
  });

  it("la saison Anti-corruption suivie couvre la formation, et elle seule", () => {
    const m = metrics(saison());
    expect(statuts(m)).toEqual({
      "art-17-II-3": "not_assessed",
      "art-17-II-6": "compliant",
      "art-17-II-7": "not_assessed",
      "art-17-II-8": "not_assessed",
    });
    expect(frameworkCoverage("SAPIN2", m).summary.coveragePct).toBe(25);
    expect(formation(m).score).toBe(0.9);
  });

  it("le statut suit le taux de la saison", () => {
    const pour = (completionRate: number) =>
      formation(metrics(saison({ completionRate }))).status;
    expect([0.8, 0.79, 0.5, 0.49, 0].map(pour)).toEqual([
      "compliant",
      "partial",
      "partial",
      "non_compliant",
      "non_compliant",
    ]);
  });

  it("la note dit sur qui porte le taux", () => {
    expect(formation(metrics(saison())).scopeNote).toContain(
      "prescrite aux groupes choisis par l'organisation (5 personnes, modules terminés : 27 sur 30).",
    );
    expect(
      formation(metrics(saison({ targeted: false, people: 1 }))).scopeNote,
    ).toContain("toute l'organisation (1 personne, ");
  });

  it("sans chiffre, la formation n'est pas évaluée et la note dit pourquoi", () => {
    const rien = { completionRate: null, completedEpisodes: 0 };
    const cas: [GrcMetrics, string][] = [
      [metrics(), "Saison absente du catalogue"],
      [metrics(saison({ ...rien, active: false })), "Saison désactivée"],
      [metrics(saison({ ...rien, episodes: 0 })), "Saison sans module publié"],
      [
        metrics(saison({ ...rien, people: 0 })),
        "des groupes sans compte actif",
      ],
      [
        metrics(saison({ ...rien, people: 0, targeted: false })),
        "Aucun compte actif à former",
      ],
    ];
    for (const [m, raison] of cas) {
      expect(formation(m).status, raison).toBe("not_assessed");
      expect(formation(m).scopeNote).toContain(raison);
    }
  });

  it("expose les 4 contrôles hors périmètre Humanix (honnêteté)", () => {
    const cov = frameworkCoverage("SAPIN2", metrics());
    expect(cov.outOfScope).toHaveLength(4);
    const refs = cov.outOfScope.map((o) => o.ref);
    expect(refs).toContain("art-17-II-1"); // code de conduite
    expect(refs).toContain("art-17-II-2"); // alerte interne
  });
});

describe("frameworkCoverage - structure générale", () => {
  it("calcule un % de couverture borné [0,100] pour chaque référentiel", () => {
    for (const ref of ["NIS2", "RGPD", "ISO27001:2022"] as const) {
      const cov = frameworkCoverage(ref, metrics({ completionRate: 0.5 }));
      expect(cov.summary.coveragePct).toBeGreaterThanOrEqual(0);
      expect(cov.summary.coveragePct).toBeLessThanOrEqual(100);
      expect(cov.controls.length).toBeGreaterThan(0);
    }
  });
});

describe("frameworkCoverage - pièces que Humanix ne produit pas", () => {
  // Le contrat de sous-traitance et le registre des traitements ne valent
  // preuve que si l'organisation en a laissé une trace (lib/conformite/
  // preuves.ts). Avant, la console les disait couverts chez tout le monde.
  const statuts = (pieces?: PiecesOrganisation) =>
    Object.fromEntries(
      frameworkCoverage("RGPD", metrics(), pieces).controls.map((c) => [
        c.ref,
        c.status,
      ]),
    );

  it("sans trace, les contrôles du contrat et du registre ne sont pas évalués", () => {
    expect(statuts()).toMatchObject({
      "art-5": "not_assessed",
      "art-28": "not_assessed",
      "art-30": "not_assessed",
      "art-25": "compliant",
      "art-33": "compliant",
    });
    const cov = frameworkCoverage("RGPD", metrics());
    expect(cov.summary.compliant).toBe(2);
    // (2 + 0) / 7 = 29 %, contre 71 % quand tout était conforme d'office.
    expect(cov.summary.coveragePct).toBe(29);
  });

  it("avec les traces, la couverture suit ce que l'organisation déclare", () => {
    expect(
      statuts({
        cgvAccepteesLe: new Date("2026-10-01T08:00:00Z"),
        cgvVersion: "1.1",
        contratSigneLe: null,
        contratReference: null,
        registre: "en_cours",
      }),
    ).toMatchObject({
      "art-5": "partial",
      "art-28": "compliant",
      "art-30": "partial",
    });
  });

  it("la note de portée dit d'où vient le statut", () => {
    const art30 = frameworkCoverage("RGPD", metrics()).controls.find(
      (c) => c.ref === "art-30",
    );
    expect(art30?.scopeNote).toContain("non renseignée");
  });

  it("un contrôle hors périmètre (aucun artefact) n'est pas couvert", () => {
    const m9 = frameworkCoverage("ANSSI-HG", metrics()).controls.find(
      (c) => c.ref === "M9",
    );
    expect(m9?.status).toBe("not_assessed");
    expect(m9?.scopeNote).toMatch(/^Hors scope/);
  });
});
