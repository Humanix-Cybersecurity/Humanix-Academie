// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests de la couverture conformité (logique pure frameworkCoverage), en
// se concentrant sur Sapin II : statut par contrôle selon les métriques,
// contrôles documentaires, hors-périmètre, et math du % de couverture.
import { describe, it, expect } from "vitest";
import { frameworkCoverage } from "./coverage";
import type { GrcMetrics } from "@/lib/grc-metrics";
import {
  estIndicateurDeSaison,
  FRAMEWORKS,
  type ControlMapping,
  type FrameworkRef,
} from "@/lib/mapping-grc";
import type { PiecesOrganisation } from "./preuves";
import { calculerSuiviSaison, modulesNommes } from "./saison-prescrite";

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
    strongAuth: { activeAccounts: 0, strongAccounts: 0, rate: null },
    ...overrides,
  };
}

/**
 * Le suivi d'une saison d'essai, compte par le vrai calcul. Les `prescrites`
 * terminent leurs `faits` modules dans l'ordre, une personne apres l'autre ;
 * les `autres` n'en terminent aucun.
 */
function suivi({
  modules = ["1", "2", "3", "4", "5", "6"],
  prescrites = 5,
  autres = 0,
  faits = 0,
  ciblee = true,
  desactivee = false,
}: {
  modules?: readonly string[];
  prescrites?: number;
  autres?: number;
  faits?: number;
  ciblee?: boolean;
  desactivee?: boolean;
} = {}) {
  const liste = (nom: string, n: number, groupes: string[]) =>
    Array.from({ length: n }, (_, i) => ({ id: `${nom}${i}`, groupes }));
  return calculerSuiviSaison({
    titre: "Saison d'essai",
    episodes: modules.map((slug) => ({ id: slug, slug })),
    desactivee,
    groupes: ciblee ? ["vise"] : [],
    personnes: [...liste("p", prescrites, ["vise"]), ...liste("a", autres, [])],
    terminees: Array.from({ length: faits }, (_, i) => ({
      userId: `p${Math.floor(i / modules.length)}`,
      episodeId: modules[i % modules.length],
    })),
  });
}

describe("frameworkCoverage - Sapin II", () => {
  const saison = (reglages: Parameters<typeof suivi>[0] = {}) => ({
    prescribedSeasons: {
      "sapin2-conformite": suivi({ faits: 27, ...reglages }),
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
    const pour = (faits: number) =>
      formation(metrics(saison({ modules: ["1"], prescrites: 100, faits })))
        .status;
    expect([80, 79, 50, 49, 0].map(pour)).toEqual([
      "compliant",
      "partial",
      "partial",
      "non_compliant",
      "non_compliant",
    ]);
  });

  it("la note dit sur qui porte le taux", () => {
    expect(formation(metrics(saison())).scopeNote).toContain(
      "Taux de complétion de la saison Anti-corruption (Sapin II), calculé sur les groupes à qui la saison est prescrite (5 personnes, modules terminés : 27 sur 30).",
    );
    expect(
      formation(metrics(saison({ ciblee: false, prescrites: 1 }))).scopeNote,
    ).toContain(
      "toute l'organisation, car la saison n'est prescrite à aucun groupe (1 personne, ",
    );
  });

  it("sans chiffre, la formation n'est pas évaluée et la note dit pourquoi", () => {
    const cas: [GrcMetrics, string][] = [
      [metrics(), "saison absente du catalogue"],
      [metrics(saison({ desactivee: true })), "saison désactivée"],
      [metrics(saison({ modules: [], faits: 0 })), "saison sans module publié"],
      [
        metrics(saison({ prescrites: 0, faits: 0 })),
        "des groupes sans compte actif",
      ],
      [
        metrics(saison({ prescrites: 0, faits: 0, ciblee: false })),
        "aucun compte actif à former",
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

describe("frameworkCoverage - les mesures jugées sur une saison", () => {
  const indicateur = (c: ControlMapping) =>
    c.artifacts.find((a) => a.type === "metric");
  const JUGEES = Object.values(FRAMEWORKS).flatMap((f) =>
    f.controls.flatMap((controle) => {
      const decide = indicateur(controle);
      return decide && estIndicateurDeSaison(decide)
        ? [{ referentiel: f.ref, controle, decide }]
        : [];
    }),
  );
  const refs = (source: string) =>
    JUGEES.filter((j) => j.decide.source === source).map((j) => j.controle.ref);
  const lire = (referentiel: FrameworkRef, ref: string, m: GrcMetrics) =>
    frameworkCoverage(referentiel, m).controls.find((c) => c.ref === ref)!;
  /** La mesure, quand seule SA saison a ete suivie, sur les reglages donnes. */
  const avecSaSaison = (
    { referentiel, controle, decide }: (typeof JUGEES)[number],
    reglages: Parameters<typeof suivi>[0],
  ) =>
    lire(
      referentiel,
      controle.ref,
      metrics({
        prescribedSeasons: {
          [String(decide.filter?.saison)]: suivi({
            modules: [...modulesNommes(decide), "un-autre-module"],
            ...reglages,
          }),
        },
      }),
    );

  it("lesquelles, et pour quel public", () => {
    // Prescrire une saison a un groupe reduit le public d'une mesure de la
    // premiere liste, pas d'une mesure de la seconde. Une mesure qui vise tous
    // les utilisateurs n'a rien a faire dans la premiere.
    expect(refs("saison_prescrite")).toEqual([
      "art-21-2-i",
      "M1",
      "M4",
      "M8",
      "M27",
      "M28",
      "M29",
      "PR.AT-02",
      "art-17-II-6",
    ]);
    expect(refs("saison_tous")).toEqual([
      "A.7.7",
      "A.8.7",
      "art-39",
      "M10",
      "M13",
      "M15",
      "M17",
      "M18",
      "M21",
      "M23",
      "M24",
      "M30",
      "M31",
      "M32",
      "M33",
      "M34",
    ]);
  });

  it("un catalogue terminé à 100 % ne dit rien d'une saison absente", () => {
    // Avant : quatorze mesures ANSSI conformes sans leur saison au catalogue.
    const m = metrics({ completionRate: 1, tenantScore: 1 });
    for (const { referentiel, controle, decide } of JUGEES) {
      const vue = lire(referentiel, controle.ref, m);
      expect([vue.status, vue.score], controle.ref).toEqual([
        "not_assessed",
        null,
      ]);
      // La console montre la note sans les artefacts : elle nomme la saison.
      expect(vue.scopeNote, controle.ref).toContain(
        `${decide.label} : non évalué, saison absente du catalogue`,
      );
    }
  });

  it("leur saison suivie par toutes les personnes visées les couvre", () => {
    for (const j of JUGEES) {
      const modules = modulesNommes(j.decide).length + 1;
      const vue = avecSaSaison(j, { prescrites: 2, faits: 2 * modules });
      expect(vue.score, j.controle.ref).toBe(1);
      // Sans seuil, le taux s'affiche et le statut reste « non évalué ».
      expect(vue.status, j.controle.ref).toBe(
        j.controle.thresholdCompliant ? "compliant" : "not_assessed",
      );
    }
  });

  it("la prescrire à deux personnes sur vingt ne couvre que les mesures à public précis", () => {
    for (const j of JUGEES) {
      const modules = modulesNommes(j.decide).length + 1;
      const vue = avecSaSaison(j, {
        prescrites: 2,
        autres: 18,
        faits: 2 * modules,
      });
      const precis = j.decide.source === "saison_prescrite";
      expect(vue.score, j.controle.ref).toBe(precis ? 1 : 0.1);
      expect(vue.scopeNote, j.controle.ref).toContain(
        precis
          ? `${j.decide.label}, calculé sur les groupes à qui la saison est prescrite (2 personnes, `
          : `${j.decide.label}, calculé sur toute l'organisation, même si la saison n'est prescrite qu'à certains groupes (20 personnes, `,
      );
    }
  });

  it("un module nommé mais retiré de la saison : non évaluée, et la note le dit", () => {
    const nommant = JUGEES.filter((j) => modulesNommes(j.decide).length > 0);
    expect(nommant.length).toBeGreaterThan(0);
    for (const j of nommant) {
      const vue = avecSaSaison(j, { modules: ["un-autre-module"], faits: 5 });
      expect(vue.status, j.controle.ref).toBe("not_assessed");
      expect(vue.scopeNote).toContain("module absent de la saison");
    }
  });

  it("la note suit l'indicateur qui décide, pas celui qui est seulement affiché", () => {
    // M16 : la saison n'est qu'affichée, son absence ne change pas le statut.
    const { scopeNote } = lire("ANSSI-HG", "M16", metrics());
    expect(scopeNote).not.toContain("saison");
  });
});

describe("frameworkCoverage - ce que fait l'organisation, ou ce que Humanix permet", () => {
  const anssi = (ref: string, m: GrcMetrics) =>
    frameworkCoverage("ANSSI-HG", m).controls.find((c) => c.ref === ref)!;
  const forts = (strongAccounts: number, activeAccounts = 10) =>
    metrics({
      strongAuth: {
        activeAccounts,
        strongAccounts,
        rate: strongAccounts / activeAccounts,
      },
    });

  it("comptes nominatifs, bons droits, pare-feu : jamais évalués", () => {
    // Avant : le score de maturité décidait de M11 et M12. Une organisation à
    // 100 % les voyait conformes, toutes les autres insuffisantes.
    const m = metrics({ ...forts(10), tenantScore: 1, completionRate: 1 });
    for (const ref of ["M11", "M12", "M20"]) {
      expect([anssi(ref, m).status, anssi(ref, m).score], ref).toEqual([
        "not_assessed",
        null,
      ]);
      expect(anssi(ref, m).scopeNote, ref).toBeTruthy();
    }
  });

  it("l'authentification forte suit les comptes, pas la maturité", () => {
    expect([6, 5, 3, 2, 0].map((n) => anssi("M16", forts(n)).status)).toEqual([
      "compliant",
      "partial",
      "partial",
      "non_compliant",
      "non_compliant",
    ]);
    const sansCompte = anssi("M16", metrics({ tenantScore: 1 }));
    expect(sansCompte.status).toBe("not_assessed");
    expect(sansCompte.scopeNote).toContain("non évalué, aucun compte actif");
  });

  it("la note donne les nombres, et dit ce que Humanix ne voit pas", () => {
    for (const note of [
      anssi("M16", forts(3)).scopeNote,
      frameworkCoverage("SOC2", forts(3)).controls.find(
        (c) => c.ref === "CC6.1",
      )!.scopeNote,
    ]) {
      expect(note).toContain("administration comprise : 3 sur 10.");
      expect(note).toContain("sans mot de passe n'est pas compté");
      expect(note).toContain("que Humanix ne voit pas");
    }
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
