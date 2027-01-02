// SPDX-License-Identifier: AGPL-3.0-or-later
// Les chiffres cites sur les pages publiques ont ete relus sur leurs
// documents d'origine le 2026-12-10. Ce test empeche le retour des citations
// introuvables, et garde les attributions exactes de celles qui restent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAMEWORKS } from "@/lib/mapping-grc";

const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const FICHIERS = [
  "app/pour-les-daf/page.tsx",
  "app/tarifs/page.tsx",
  "app/certificat/page.tsx",
  "app/presse/page.tsx",
  "app/manifeste/page.tsx",
  "app/famille/page.tsx",
  "app/opsec-phishing/page.tsx",
  "app/admin/vishing/page.tsx",
  "components/PlanGate.tsx",
  "components/BusinessImpactView.tsx",
  "lib/posters/themes.ts",
  "lib/ai/explain.ts",
  "lib/vishing/script-generator.ts",
];

describe("citations introuvables dans les documents d'origine", () => {
  it.each([
    ["l'ANSSI ne publie pas ce chiffre", /ANSSI 2024/],
    ["Tracfin ne chiffre pas ces fraudes", /Tracfin 2024|Selon Tracfin/],
    ["Cybermalveillance ne donne aucun montant", /Cybermalveillance 2024/],
    ["le +442 % vient de CrowdStrike", /Hoxhunt threat report/],
    ["rapport Hiscox France 2026 introuvable", /rapport sectoriel 2026/],
    ["aucun bareme de prime publie", /5 à 15 %|−15 à −40 %|baisses de prime/],
    ["aucune cible de marche publiee", /cible standard du marché/],
    ["aucune statistique de delai", /statistiquement arrive/],
    ["90 % attribue a personne", /90 % des (cyber)?attaques|90 % des arnaques/],
    ["90 % des outils", /90 % des outils/],
    ["IBM, Kaspersky : citations introuvables", /IBM Security 2024|Kaspersky/],
    ["chiffres sans source", /5 800 €|38% des incidents|80 % des cas/],
  ])("%s", (_raison, interdit) => {
    for (const f of FICHIERS) {
      expect(lire(f), f).not.toMatch(interdit);
    }
  });
});

describe("attributions exactes des chiffres gardes", () => {
  it("le facteur humain vient du DBIR 2026 de Verizon", () => {
    const daf = lire("app/pour-les-daf/page.tsx");
    expect(daf).toContain('value="62 %"');
    expect(daf).toContain("Verizon, DBIR 2026");
    expect(lire("app/manifeste/page.tsx")).toContain("Verizon, DBIR 2026");
    expect(lire("app/presse/page.tsx")).toContain("DBIR 2026 de Verizon");
  });

  it("le vishing vient de CrowdStrike, et de Cisco Talos pour les 60 %", () => {
    for (const f of [
      "app/pour-les-daf/page.tsx",
      "app/admin/vishing/page.tsx",
      "components/PlanGate.tsx",
    ]) {
      expect(lire(f), f).toContain("CrowdStrike, Global Threat Report 2025");
    }
    const vishing = lire("app/admin/vishing/page.tsx");
    expect(vishing).toContain("Cisco Talos");
    expect(vishing).toContain("cas d'hameçonnage");
  });

  it("la fraude au virement vient de la Banque de France", () => {
    expect(lire("app/pour-les-daf/page.tsx")).toContain("Banque de France");
    expect(lire("lib/ai/explain.ts")).toContain("La Banque de France");
  });

  it("le taux de clic dit sa source et sa limite", () => {
    const tarifs = lire("app/tarifs/page.tsx");
    expect(tarifs).toContain("KnowBe4 2025, sans groupe témoin");
    expect(tarifs).toContain("essai contrôlé indépendant");
  });

  it("les mots de passe : edition et perimetre du DBIR", () => {
    expect(lire("lib/posters/themes.ts")).toContain(
      "81 % des violations par piratage exploitaient des mots de passe volés ou faibles. - Verizon, DBIR 2017",
    );
  });

  it("Sapin II : seuils cumulatifs, amende maximale, bonne saison", () => {
    const daf = lire("app/pour-les-daf/page.tsx");
    expect(daf).toContain("Au moins 500 salariés et plus de 100 M€");
    expect(daf).toContain("peut atteindre 1 M€");
    expect(daf).toContain("La saison Anti-corruption");
    for (const f of [
      "app/pour-les-daf/page.tsx",
      "docs/COMPLIANCE_SAPIN2.md",
    ]) {
      expect(lire(f), f).not.toMatch(/500\s+salariés\s+ou\b/i);
    }
  });

  it("Sapin II : on couvre la formation, on ne rend pas conforme", () => {
    const manifeste = lire("app/manifeste/page.tsx").replace(/\s+/g, " ");
    expect(manifeste).toContain("la loi Sapin II");
    expect(manifeste).not.toMatch(/Conforme[^."]*Sapin II/);
    expect(manifeste).not.toMatch(/1 M€ d'amende/);
    // Le document dit « Oui » pour les mesures que la grille juge, et elles
    // seules.
    const oui = [
      ...lire("docs/COMPLIANCE_SAPIN2.md").matchAll(
        /^\| (\d)\s+\|[^|]*\| \*\*Oui\*\*/gm,
      ),
    ].map((m) => `art-17-II-${m[1]}`);
    expect(oui).toEqual(
      FRAMEWORKS.SAPIN2.controls
        .filter((c) => c.artifacts.length > 0)
        .map((c) => c.ref),
    );
  });

  it("NIS 2 : entites essentielles, plafond d'au moins 10 M€", () => {
    expect(lire("lib/posters/themes.ts")).toMatch(
      /entité essentielle.*au moins 10 M€ ou 2 %/,
    );
  });
});
