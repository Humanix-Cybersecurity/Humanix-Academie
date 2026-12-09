// SPDX-License-Identifier: AGPL-3.0-or-later
// Coherence de la simulation economique : un rapport, une economie et un cout
// affiches ensemble doivent se recalculer l'un par l'autre.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  COUT_SUR_DEVIS_ESTIME,
  PROBABILITE_REFERENCE,
  coutHumanixAnnuel,
  lignesSimulation,
  simulerEconomie,
} from "@/lib/business-impact-economie";
import { explainRoi } from "@/lib/business-impact-methodology";
import type { BusinessImpact } from "@/lib/business-impact";
import { PLAN_FREE_SEATS, PLAN_SEATS } from "@/lib/plans";
import { montantEcheanceCentimes } from "@/lib/prix";
import BusinessHero from "@/components/admin/business/BusinessHero";

const TAILLES = [1, 5, 6, 10, 15, 16, 40, 50, 51, 100, 101, 250, 251, 900];
const SCORES = [0, 20, 39, 40, 50, 54, 55, 60, 69, 70, 84, 85, 100];

function impactDe(sieges: number, score: number): BusinessImpact {
  return {
    ...simulerEconomie(sieges, score),
    collectiveScore: score,
    scoreVerdict: "bon",
    totalSeats: sieges,
    averageRiskScore: score,
    trend: [],
    byService: [],
    topActions: [],
  };
}

/** Tous les nombres d'un texte, espaces de milliers retires. */
function nombres(texte: string): number[] {
  return [
    ...texte.replace(/[   ](?=\d{3})/g, "").matchAll(/\d+(?:,\d+)?/g),
  ].map((m) => Number(m[0].replace(",", ".")));
}

describe("le cas qui a revele l'ecart : 10 personnes, score 60", () => {
  const e = simulerEconomie(10, 60);

  it("900 € de pertes evitees, 180 € de cout, 720 € de gain net", () => {
    expect(e.grossAnnualSaving).toBe(900);
    expect(e.humanixAnnualCost).toBe(180);
    expect(e.netAnnualGain).toBe(720);
  });

  it("le ×5 est le rapport des pertes evitees au cout, pas du gain net", () => {
    expect(e.savingToCostRatio).toBe(5);
    expect(e.grossAnnualSaving / e.humanixAnnualCost).toBe(5);
    expect(e.netAnnualGain / e.humanixAnnualCost).toBe(4);
  });

  it("l'ecran montre le numerateur du rapport a cote du rapport", () => {
    const html = renderToStaticMarkup(
      BusinessHero({
        collectiveScore: 60,
        scoreVerdict: "bon",
        totalSeats: 10,
        expectedAnnualLoss: e.expectedAnnualLoss,
        incidentProbability12m: e.incidentProbability12m,
        estimatedIncidentCost: e.estimatedIncidentCost,
        simulation: lignesSimulation(e),
      }),
    );
    expect(html).toContain("Simulation");
    expect(html).toContain("×5");
    expect(html).toContain("Pertes évitées estimées : 900 €/an");
    expect(html).toContain("Coût Humanix : 180 €/an TTC");
    expect(html).toContain("Gain net estimé, coût déduit : 720 €/an");
    expect(html).toContain("Hypothèses");
    expect(html).not.toMatch(/ROI/);
  });
});

describe("sur toute la grille des tailles et des scores", () => {
  const cas = TAILLES.flatMap((n) => SCORES.map((s) => [n, s] as const));

  it.each(cas)("%i personnes, score %i : les chiffres se tiennent", (n, s) => {
    const e = simulerEconomie(n, s);

    // Rien de negatif n'est jamais presente comme une economie.
    expect(e.grossAnnualSaving).toBeGreaterThanOrEqual(0);
    expect(e.netAnnualGain).toBeGreaterThanOrEqual(0);

    // Pertes evitees = reference - actuel, plancher a zero.
    expect(e.baselineExpectedLoss).toBe(
      Math.round(e.estimatedIncidentCost * PROBABILITE_REFERENCE),
    );
    expect(e.grossAnnualSaving).toBe(
      Math.max(0, e.baselineExpectedLoss - e.expectedAnnualLoss),
    );

    // Gain net = pertes evitees - cout, plancher a zero.
    expect(e.netAnnualGain).toBe(
      Math.max(0, e.grossAnnualSaving - e.humanixAnnualCost),
    );

    // Le rapport se recalcule a partir des deux montants affiches avec lui.
    if (e.savingToCostRatio === null) {
      expect(e.humanixAnnualCost === 0 || e.grossAnnualSaving === 0).toBe(true);
    } else {
      expect(e.savingToCostRatio).toBe(
        Math.round((e.grossAnnualSaving / e.humanixAnnualCost) * 10) / 10,
      );
      expect(e.savingToCostRatio).toBeGreaterThan(0);
    }
  });

  it.each(cas)(
    "%i personnes, score %i : les lignes disent les chiffres calcules",
    (n, s) => {
      const e = simulerEconomie(n, s);
      const l = lignesSimulation(e);
      if (e.savingToCostRatio !== null) {
        expect(nombres(l.rapport)).toEqual([e.savingToCostRatio]);
        expect(nombres(l.pertesEvitees)).toEqual([e.grossAnnualSaving]);
      } else {
        expect(l.rapport).toBe("-");
      }
      expect(nombres(l.cout)[0]).toBe(e.humanixAnnualCost);
      expect(nombres(l.gainNet)).toEqual([e.netAnnualGain]);
      expect(nombres(l.hypotheses)).toEqual([
        Math.round(e.baselineProbability * 100),
        Math.round(e.incidentProbability12m * 100),
        e.estimatedIncidentCost,
      ]);
    },
  );

  it.each(cas)(
    "%i personnes, score %i : la methodologie reprend les memes chiffres",
    (n, s) => {
      const impact = impactDe(n, s);
      const x = explainRoi(impact);
      const valeur = (nom: string) =>
        nombres(x.variables.find((v) => v.name.startsWith(nom))!.value)[0];
      expect(x.title).toContain("simulation");
      expect(x.valueLabel).toBe(lignesSimulation(impact).rapport);
      expect(valeur("Scénario de référence")).toBe(impact.baselineExpectedLoss);
      expect(valeur("Votre scénario")).toBe(impact.expectedAnnualLoss);
      expect(valeur("Pertes évitées")).toBe(impact.grossAnnualSaving);
      expect(valeur("Coût Humanix")).toBe(impact.humanixAnnualCost);
      expect(valeur("Gain net")).toBe(impact.netAnnualGain);
    },
  );
});

describe("le cout vient de la grille, pas d'une copie", () => {
  it("gratuit jusqu'au nombre de sieges offerts", () => {
    expect(coutHumanixAnnuel(PLAN_FREE_SEATS.starter).euros).toBe(0);
    expect(coutHumanixAnnuel(PLAN_FREE_SEATS.starter + 1).euros).toBe(
      montantEcheanceCentimes("starter", "annual", 6)! / 100,
    );
  });

  it("forfait Starter, puis Pro au siege", () => {
    expect(coutHumanixAnnuel(PLAN_SEATS.starter).euros).toBe(
      montantEcheanceCentimes("starter", "annual", PLAN_SEATS.starter)! / 100,
    );
    expect(coutHumanixAnnuel(PLAN_SEATS.starter + 1).euros).toBe(
      montantEcheanceCentimes("pro", "annual", PLAN_SEATS.starter + 1)! / 100,
    );
    expect(coutHumanixAnnuel(PLAN_SEATS.pro).euros).toBe(
      montantEcheanceCentimes("pro", "annual", PLAN_SEATS.pro)! / 100,
    );
  });

  it("au-dela, une estimation annoncee comme telle", () => {
    const c = coutHumanixAnnuel(PLAN_SEATS.pro + 1);
    expect(c).toEqual({ euros: COUT_SUR_DEVIS_ESTIME, estimation: true });
    expect(lignesSimulation(simulerEconomie(400, 90)).cout).toContain(
      "estimation",
    );
  });
});

describe("les cas ou le rapport n'a pas de sens", () => {
  it("offre gratuite : pas de « ×0 », pas de division", () => {
    const e = simulerEconomie(4, 90);
    expect(e.savingToCostRatio).toBeNull();
    expect(lignesSimulation(e).cout).toContain("offre gratuite");
    expect(e.netAnnualGain).toBe(e.grossAnnualSaving);
  });

  it("score sous la reference : pas de rapport negatif", () => {
    const e = simulerEconomie(10, 45);
    expect(e.expectedAnnualLoss).toBeGreaterThan(e.baselineExpectedLoss);
    expect(e.grossAnnualSaving).toBe(0);
    expect(e.savingToCostRatio).toBeNull();
    expect(lignesSimulation(e).pertesEvitees).toContain("Pas de pertes");
  });
});
