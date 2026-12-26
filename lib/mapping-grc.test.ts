// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests du mapping GRC.
// Critique : un mapping incorrect = surcote artificielle de la conformité
// = audit raté quand le RSSI vérifie. Notre intégrité commerciale en dépend.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { SAISON_TAGS } from "../prisma/catalog-tags";
import { modulesNommes } from "./conformite/saison-prescrite";
import {
  FRAMEWORKS,
  SUPPORTED_FRAMEWORKS,
  estIndicateurDeSaison,
  statusFromMetric,
  isDocumentaryOnly,
  type ArtifactSource,
  type ControlMapping,
} from "./mapping-grc";

// Le vrai fichier, pas le lien prisma/catalog-saisons.ts : en CI le contenu
// prive est absent et le lien mene a un catalogue vide.
const catalogueCommercial = join(
  __dirname,
  "../content-pro/prisma/catalog-saisons.ts",
);

describe("FRAMEWORKS catalog", () => {
  it("expose les 7 référentiels supportés", () => {
    // SAPIN2 (loi anti-corruption FR) ajoute apres la redaction initiale.
    // SOC2 (AICPA Trust Services Criteria) ajoute 2026-05-24 pour
    // faciliter les due diligence clients B2B (notamment US ou ETI FR
    // avec donneurs d'ordre US). Cf. lib/mapping-grc.ts section SOC2.
    expect(SUPPORTED_FRAMEWORKS).toEqual([
      "ISO27001:2022",
      "NIS2",
      "RGPD",
      "ANSSI-HG",
      "NIST-CSF",
      "SAPIN2",
      "SOC2",
    ]);
  });

  it("FRAMEWORKS et SUPPORTED_FRAMEWORKS sont synchronisés", () => {
    for (const ref of SUPPORTED_FRAMEWORKS) {
      expect(FRAMEWORKS[ref]).toBeDefined();
      expect(FRAMEWORKS[ref].ref).toBe(ref);
    }
  });

  it("chaque framework a au moins 1 contrôle mappé", () => {
    for (const fw of Object.values(FRAMEWORKS)) {
      expect(fw.controls.length).toBeGreaterThan(0);
    }
  });

  it("chaque framework a un titre, éditeur et URL officielle", () => {
    for (const fw of Object.values(FRAMEWORKS)) {
      expect(fw.title).toBeTruthy();
      expect(fw.publisher).toBeTruthy();
      expect(fw.url).toMatch(/^https?:\/\//);
    }
  });

  it("chaque contrôle a soit un artifact source, soit un scopeNote explicite", () => {
    // Permet aux mesures volontairement hors-scope plateforme SaaS d'apparaitre
    // dans `controls` (avec artifacts vide + scopeNote justifiant) pour etre
    // affichees dans le sommaire mesure par mesure (cf. /conformite/anssi-hg)
    // tout en garantissant qu'aucun controle ne passe en silence sans
    // documentation. Cas typique : ANSSI HG M9, M19, M22, M25 (architecture
    // reseau du client, hors scope d'un SaaS de sensibilisation).
    for (const fw of Object.values(FRAMEWORKS)) {
      for (const c of fw.controls) {
        const hasArtifacts = c.artifacts.length > 0;
        const hasScopeNote =
          typeof c.scopeNote === "string" && c.scopeNote.length > 0;
        expect(
          hasArtifacts || hasScopeNote,
          `Le controle ${c.ref} doit avoir au moins un artifact OU un scopeNote (hors-scope explicite).`,
        ).toBe(true);
      }
    }
  });

  it("les seuils thresholdPartial < thresholdCompliant si présents", () => {
    for (const fw of Object.values(FRAMEWORKS)) {
      for (const c of fw.controls) {
        if (
          c.thresholdCompliant !== undefined &&
          c.thresholdPartial !== undefined
        ) {
          expect(c.thresholdPartial).toBeLessThan(c.thresholdCompliant);
        }
      }
    }
  });

  it("expose ISO 27001 avec la bonne structure (Annexe A)", () => {
    const iso = FRAMEWORKS["ISO27001:2022"];
    expect(iso.publisher).toMatch(/ISO/);
    // ISO 27001 contient 93 contrôles dans la version 2022
    // On ne teste pas le nombre exact (couverture partielle = OK)
    // mais on s'assure que des refs typiques sont présentes
    const refs = iso.controls.map((c) => c.ref);
    const hasAnnexA = refs.some((r) => /^A\.\d/.test(r));
    expect(hasAnnexA).toBe(true);
  });

  it("expose NIS2 avec des refs cohérentes (article 21 §2)", () => {
    const nis2 = FRAMEWORKS["NIS2"];
    const refs = nis2.controls.map((c) => c.ref);
    // NIS2 article 21 §2 (a-j)
    const hasArt21 = refs.some((r) => /art-21|21-2/.test(r.toLowerCase()));
    expect(hasArt21).toBe(true);
  });
});

describe("ce que mesurent les indicateurs", () => {
  const INDICATEURS = Object.values(FRAMEWORKS).flatMap((f) =>
    f.controls.flatMap((c) =>
      c.artifacts
        .filter((a) => a.type === "metric")
        .map((a) => ({ ou: `${f.ref} ${c.ref} : ${a.label}`, a })),
    ),
  );
  const DE_SAISON = INDICATEURS.filter(({ a }) => estIndicateurDeSaison(a));

  it("aucun ne porte un filtre que le calcul ignore", () => {
    // Avant : seize mesures ANSSI, RGPD et NIST annoncaient une saison ou un
    // public precis, et affichaient la completion de tout le catalogue. Leur
    // filtre (categorie, audience, role) n'etait lu nulle part.
    const LUS: Partial<Record<ArtifactSource["source"], string[]>> = {
      saison_prescrite: ["saison", "modules"],
      saison_tous: ["saison", "modules"],
    };
    const ignores = INDICATEURS.flatMap(({ ou, a }) =>
      Object.keys(a.filter ?? {})
        .filter((cle) => !LUS[a.source]?.includes(cle))
        .map((cle) => `${ou} (${cle})`),
    );
    expect(ignores).toEqual([]);
  });

  it("le libellé dit ce que l'indicateur mesure", () => {
    // Avant : le score de maturité s'affichait comme un « taux d'utilisateurs
    // MFA actif » ou des « comptes nominatifs », et décidait du statut.
    const DIT: Partial<Record<ArtifactSource["source"], RegExp>> = {
      tenant_score: /maturit/i,
      completion_rate: /^Taux de complétion /,
      saison_prescrite: /^Taux de complétion .*saison/,
      saison_tous: /^Taux de complétion .*saison/,
      phishing_report_rate: /^Taux de signalement /,
      strong_auth_rate: /^Taux de comptes .*authentification forte/,
    };
    for (const { ou, a } of INDICATEURS)
      expect(a.label, ou).toMatch(DIT[a.source] ?? "source à décrire ici");
  });

  it("chaque saison citée existe", () => {
    expect(DE_SAISON.length).toBeGreaterThan(0);
    for (const { ou, a } of DE_SAISON)
      expect(Object.keys(SAISON_TAGS), ou).toContain(a.filter?.saison);
  });

  it.skipIf(!existsSync(catalogueCommercial))(
    "chaque module cité existe dans sa saison",
    async () => {
      // Chemin variable : tsc ne doit pas résoudre ce module, absent en CI.
      const { CATALOG_SAISONS } = (await import(
        /* @vite-ignore */ catalogueCommercial
      )) as {
        CATALOG_SAISONS: { slug: string; episodes: { slug: string }[] }[];
      };
      for (const { ou, a } of DE_SAISON) {
        const saison = CATALOG_SAISONS.find((s) => s.slug === a.filter?.saison);
        expect(
          saison?.episodes.map((e) => e.slug),
          ou,
        ).toEqual(expect.arrayContaining(modulesNommes(a)));
      }
    },
  );
});

describe("statusFromMetric", () => {
  const sampleControl: ControlMapping = {
    ref: "TEST.1",
    name: "Test control",
    artifacts: [
      { type: "metric", source: "completion_rate", label: "Taux completion" },
    ],
    thresholdCompliant: 0.7,
    thresholdPartial: 0.4,
  };

  it("retourne 'not_assessed' si la valeur est null/undefined", () => {
    expect(statusFromMetric(null, sampleControl)).toBe("not_assessed");
    expect(statusFromMetric(undefined, sampleControl)).toBe("not_assessed");
  });

  it("retourne 'compliant' si valeur >= seuil compliant", () => {
    expect(statusFromMetric(0.7, sampleControl)).toBe("compliant");
    expect(statusFromMetric(0.95, sampleControl)).toBe("compliant");
    expect(statusFromMetric(1.0, sampleControl)).toBe("compliant");
  });

  it("retourne 'partial' si valeur entre [partial, compliant[", () => {
    expect(statusFromMetric(0.4, sampleControl)).toBe("partial");
    expect(statusFromMetric(0.55, sampleControl)).toBe("partial");
    expect(statusFromMetric(0.69, sampleControl)).toBe("partial");
  });

  it("retourne 'non_compliant' si valeur < seuil partial", () => {
    expect(statusFromMetric(0.39, sampleControl)).toBe("non_compliant");
    expect(statusFromMetric(0.0, sampleControl)).toBe("non_compliant");
  });

  it("retourne 'not_assessed' si pas de threshold défini (intégrité audit)", () => {
    const noThreshold: ControlMapping = {
      ref: "NOT.1",
      name: "Sans seuil",
      artifacts: [{ type: "metric", source: "completion_rate", label: "Taux" }],
    };
    // Sans seuil explicite, on ne PEUT pas évaluer la conformité.
    // Le défaut "compliant" précédent faussait les rapports audit
    // (un score à 0% apparaissait COMPLIANT). Les contrôles purement
    // documentaires doivent utiliser des artifacts policy/document
    // pour être court-circuités par isDocumentaryOnly().
    expect(statusFromMetric(1, noThreshold)).toBe("not_assessed");
    expect(statusFromMetric(0, noThreshold)).toBe("not_assessed");
  });

  it("ne surcote JAMAIS sans donnée (intégrité Humanix)", () => {
    expect(statusFromMetric(null, sampleControl)).toBe("not_assessed");
    expect(statusFromMetric(undefined, sampleControl)).toBe("not_assessed");
    // ne jamais retourner compliant sans valeur
  });
});

describe("ANSSI - guide d'hygiène", () => {
  const { controls, outOfScope } = FRAMEWORKS["ANSSI-HG"];

  it("une mesure hors périmètre garde sa ligne dans la grille, sans artefact", () => {
    // Sortie de `controls`, une preuve déjà poussée vers CISO Assistant n'y
    // serait plus jamais corrigée.
    const sansArtefact = controls.filter((c) => c.artifacts.length === 0);
    expect(sansArtefact.map((c) => c.ref)).toEqual(
      outOfScope.map((c) => c.ref),
    );
  });
});

describe("Sapin II - article 17", () => {
  const { controls, outOfScope } = FRAMEWORKS.SAPIN2;

  it("une seule mesure est jugée : la formation, sur la saison Anti-corruption", () => {
    // Avant : la maturité cyber, le catalogue entier, les certificats et le
    // signalement d'hameçonnage faisaient passer quatre mesures pour couvertes.
    const jugees = controls.filter((c) => c.artifacts.length > 0);
    expect(jugees.map((c) => c.ref)).toEqual(["art-17-II-6"]);
    expect(jugees[0].artifacts.map((a) => [a.type, a.source])).toEqual([
      ["metric", "saison_prescrite"],
      ["report", "suivi_par_groupe"],
    ]);
    expect(jugees[0].artifacts[0].filter).toEqual({
      saison: "sapin2-conformite",
    });
  });

  it("les huit mesures de la loi ont chacune leur réponse", () => {
    expect(
      [...controls, ...outOfScope].map((c) => c.ref.slice(-1)).sort(),
    ).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("les noms des preuves déjà poussées ne changent pas", () => {
    // CISO Assistant retrouve une preuve par son nom. Renommée ou sortie de
    // `controls`, l'ancienne resterait « approuvée » chez le client.
    expect(controls.map((c) => `${c.ref} · ${c.name}`)).toEqual([
      "art-17-II-3 · Cartographie des risques de corruption (volet humain)",
      "art-17-II-6 · Dispositif de formation des cadres et personnels exposés",
      "art-17-II-7 · Régime disciplinaire (preuve de connaissance du régime)",
      "art-17-II-8 · Dispositif de contrôle et évaluation interne des mesures",
    ]);
  });
});

describe("isDocumentaryOnly", () => {
  it("retourne true si TOUS les artifacts sont policy ou document", () => {
    const c: ControlMapping = {
      ref: "X",
      name: "X",
      artifacts: [
        { type: "policy", source: "pack_nis2_pdf", label: "P" },
        { type: "document", source: "dpa_pdf", label: "D" },
      ],
    };
    expect(isDocumentaryOnly(c)).toBe(true);
  });

  it("retourne false si au moins un artifact est metric/report/event_log", () => {
    const withMetric: ControlMapping = {
      ref: "X",
      name: "X",
      artifacts: [
        { type: "policy", source: "pack_nis2_pdf", label: "P" },
        { type: "metric", source: "tenant_score", label: "Score" },
      ],
    };
    expect(isDocumentaryOnly(withMetric)).toBe(false);
  });

  it("retourne true si artifacts vide (vide = vacuously true mais corner case)", () => {
    const empty: ControlMapping = { ref: "X", name: "X", artifacts: [] };
    expect(isDocumentaryOnly(empty)).toBe(true);
  });
});
