// SPDX-License-Identifier: AGPL-3.0-or-later
// La methodologie de l'impact business ne cite que des documents relus, et
// dit que les baremes de la simulation sont des hypotheses.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { simulerEconomie } from "@/lib/business-impact-economie";
import type { BusinessImpact } from "@/lib/business-impact";
import {
  METHODOLOGY_LIMITATIONS,
  SOURCES_VERIFIEES,
  buildAllExplanations,
} from "./business-impact-methodology";

const impact = {
  ...simulerEconomie(40, 72),
  collectiveScore: 72,
  totalSeats: 40,
} as BusinessImpact;
const explications = buildAllExplanations(impact);
const verifiees = Object.values(SOURCES_VERIFIEES);
const tout = JSON.stringify(explications) + METHODOLOGY_LIMITATIONS.join(" ");

describe("les sources citees", () => {
  it("chaque explication cite au moins un repere", () => {
    for (const e of explications) expect(e.sources.length).toBeGreaterThan(0);
  });

  it("toutes viennent de la liste des documents relus", () => {
    for (const e of explications) {
      for (const s of e.sources) expect(verifiees).toContain(s);
    }
  });

  it("chaque document relu a un nom date, un detail et un lien https", () => {
    for (const s of verifiees) {
      expect(s.name).toMatch(/20\d\d/);
      expect(s.detail.length).toBeGreaterThan(60);
      // ISO 27001 est une norme payante : pas de lien vers son texte.
      if (s !== SOURCES_VERIFIEES.iso27001) {
        expect((s as { url?: string }).url).toMatch(/^https:\/\//);
      }
    }
  });

  it.each([
    "Tracfin",
    "Generali",
    "Référentiel Hygiène",
    "Baromètre Hiscox",
    "cert-fr",
    "232 000",
    "ROI moyen",
    "1 PME sur 2",
    "4× moindre",
    "standards ISO 27001",
  ])("« %s » n'est plus cite : introuvable dans les documents", (terme) => {
    expect(tout).not.toContain(terme);
  });

  it("les chiffres cites sont ceux des documents", () => {
    expect(SOURCES_VERIFIEES.cybermalveillance.detail).toContain("16 %");
    expect(SOURCES_VERIFIEES.cybermalveillance.detail).toContain("588");
    expect(SOURCES_VERIFIEES.hiscox.detail).toContain("15 000 €");
    expect(SOURCES_VERIFIEES.courDesComptes.detail).toContain("466 000 €");
    expect(SOURCES_VERIFIEES.ibm.detail).toContain("4,15 millions USD");
    expect(SOURCES_VERIFIEES.ibm.detail).toContain("5,10 millions USD");
    expect(SOURCES_VERIFIEES.ibm.detail).toContain("pas un périmètre PME");
  });
});

describe("les baremes sont presentes comme des hypotheses", () => {
  const [, cout, rapport] = explications;

  it("le cout par taille et la probabilite par score", () => {
    const textes = cout.variables.map((v) => v.explain ?? "");
    expect(textes[0]).toContain("hypothèse de la simulation");
    expect(textes[1]).toContain("Hypothèse de la simulation");
    expect(cout.comexPitch).toContain("hypothèses de simulation");
    expect(cout.comexPitch).not.toContain("mathématiquement");
  });

  it("le scenario de reference", () => {
    expect(rapport.variables[0].explain).toContain(
      "Hypothèse de la simulation",
    );
    expect(rapport.comexPitch).toContain("simulation sur hypothèses");
    expect(rapport.comexPitch).not.toContain("statistiquement");
  });

  it("les limites le redisent, sans chiffre invente", () => {
    const limites = METHODOLOGY_LIMITATIONS.join(" ");
    expect(limites).toContain("hypothèse de la simulation");
    expect(limites).not.toMatch(/\+20 ?%|5 à 10 ans|moyenne PME française/);
  });

  it("le score ne se reclame d'aucun seuil de norme", () => {
    expect(explications[0].comexPitch).toContain("aucune norme ne fixe");
  });
});

describe("les autres ecrans ne citent plus ces sources", () => {
  it.each([
    ["components/CodirMode.tsx", /ANSSI 2024|Hiscox 2023/],
    ["app/tarifs/page.tsx", /35 000 €|Tracfin/],
    ["lib/business-impact.ts", /Tracfin|Generali/],
  ])("%s", (fichier, interdit) => {
    expect(readFileSync(join(process.cwd(), fichier), "utf8")).not.toMatch(
      interdit,
    );
  });
});
