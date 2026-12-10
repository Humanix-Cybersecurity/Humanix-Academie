// SPDX-License-Identifier: AGPL-3.0-or-later
// La simulation economique de l'impact business, en un seul endroit.
//
// Trois ecrans et la methodologie affichent ces chiffres. Ils les
// recalculaient chacun de leur cote, et l'ecran titrait « ROI ×5 » au-dessus
// d'une « economie de 720 € » pour un « cout de 180 € » : 720 / 180 = 4. Le
// ×5 rapportait l'economie AVANT cout (900 €) au cout, le 720 € etait
// l'economie APRES cout. Deux grandeurs sous un meme mot.
//
// Ici chaque grandeur a un nom et une seule formule :
//   pertes evitees = perte attendue de reference - perte attendue actuelle
//   gain net       = pertes evitees - cout
//   rapport        = pertes evitees / cout     (« ×5 »)
// et donc, toujours : gain net = (rapport - 1) × cout.
//
// Module pur : ni base de donnees, ni horloge. C'est une SIMULATION sur des
// ordres de grandeur publics, pas une mesure : les ecrans le disent.

import { PLAN_FREE_SEATS, PLAN_SEATS } from "@/lib/plans";
import { montantEcheanceCentimes } from "@/lib/prix";

/**
 * Probabilite annuelle d'incident retenue pour une equipe non formee : le
 * point de comparaison de toute la simulation.
 */
export const PROBABILITE_REFERENCE = 0.25;

/** Estimation plancher d'une offre sur devis, en euros par an. */
export const COUT_SUR_DEVIS_ESTIME = 5000;

export type EconomieSimulee = {
  /** Cout moyen d'un incident pour une equipe de cette taille (€). */
  estimatedIncidentCost: number;
  /** Probabilite d'incident sur 12 mois au score actuel (0..1). */
  incidentProbability12m: number;
  /** Perte attendue actuelle : cout × probabilite (€/an). */
  expectedAnnualLoss: number;
  /** Probabilite de reference, equipe non formee (0..1). */
  baselineProbability: number;
  /** Perte attendue de reference : cout × probabilite de reference (€/an). */
  baselineExpectedLoss: number;
  /** Pertes evitees, AVANT cout Humanix. Jamais negatif (€/an). */
  grossAnnualSaving: number;
  /** Cout Humanix au tarif public annuel, TTC (€/an). */
  humanixAnnualCost: number;
  /** True quand le cout est une estimation d'offre sur devis. */
  humanixCostIsEstimate: boolean;
  /** Gain net : pertes evitees MOINS cout. Jamais negatif (€/an). */
  netAnnualGain: number;
  /**
   * Pertes evitees rapportees au cout, a une decimale (« ×5 »). `null` quand
   * le rapport n'a pas de sens : offre gratuite, ou aucune perte evitee.
   */
  savingToCostRatio: number | null;
};

/**
 * Cout d'un incident selon la taille de l'equipe. HYPOTHESE de la
 * simulation : aucune etude ne donne ce bareme (cf. les reperes publics
 * verifies dans lib/business-impact-methodology.ts).
 */
export function coutIncident(sieges: number): number {
  if (sieges <= 10) return 18000;
  if (sieges <= 50) return 35000;
  if (sieges <= 100) return 65000;
  if (sieges <= 250) return 120000;
  return 280000;
}

/** Probabilite annuelle d'incident selon le score collectif. */
export function probabiliteIncident(score: number): number {
  if (score >= 85) return 0.04;
  if (score >= 70) return 0.1;
  if (score >= 55) return 0.2;
  if (score >= 40) return 0.32;
  return 0.45;
}

/**
 * Cout annuel Humanix pour `sieges` personnes, au tarif public en engagement
 * annuel. Lu dans la grille (lib/prix.ts) et les paliers (lib/plans.ts),
 * jamais recopie : un prix qui change ici change partout.
 */
export function coutHumanixAnnuel(sieges: number): {
  euros: number;
  estimation: boolean;
} {
  if (sieges <= PLAN_FREE_SEATS.starter) return { euros: 0, estimation: false };
  const plan = sieges <= PLAN_SEATS.starter ? "starter" : "pro";
  if (sieges <= PLAN_SEATS[plan]) {
    const centimes = montantEcheanceCentimes(plan, "annual", sieges);
    if (centimes !== null) return { euros: centimes / 100, estimation: false };
  }
  return { euros: COUT_SUR_DEVIS_ESTIME, estimation: true };
}

export function simulerEconomie(
  sieges: number,
  scoreCollectif: number,
): EconomieSimulee {
  const estimatedIncidentCost = coutIncident(sieges);
  const incidentProbability12m = probabiliteIncident(scoreCollectif);
  const expectedAnnualLoss = Math.round(
    estimatedIncidentCost * incidentProbability12m,
  );
  const baselineExpectedLoss = Math.round(
    estimatedIncidentCost * PROBABILITE_REFERENCE,
  );
  // Sous la reference (score faible), il n'y a pas d'economie a afficher :
  // on ne presente pas une perte supplementaire comme un « ROI negatif ».
  const grossAnnualSaving = Math.max(
    0,
    baselineExpectedLoss - expectedAnnualLoss,
  );
  const cout = coutHumanixAnnuel(sieges);
  const netAnnualGain = Math.max(0, grossAnnualSaving - cout.euros);
  const savingToCostRatio =
    cout.euros === 0 || grossAnnualSaving === 0
      ? null
      : Math.round((grossAnnualSaving / cout.euros) * 10) / 10;

  return {
    estimatedIncidentCost,
    incidentProbability12m,
    expectedAnnualLoss,
    baselineProbability: PROBABILITE_REFERENCE,
    baselineExpectedLoss,
    grossAnnualSaving,
    humanixAnnualCost: cout.euros,
    humanixCostIsEstimate: cout.estimation,
    netAnnualGain,
    savingToCostRatio,
  };
}

/** « 1 234 » : un montant en euros entiers, espace insecable fine exclue. */
function euros(n: number): string {
  return Math.round(n).toLocaleString("fr-FR");
}

/**
 * Les trois phrases que tout ecran montre sous le rapport : d'ou vient le
 * chiffre, ce qu'il coute, ce qu'il reste. Un seul texte pour trois ecrans.
 */
export function lignesSimulation(e: EconomieSimulee): {
  rapport: string;
  pertesEvitees: string;
  cout: string;
  gainNet: string;
  hypotheses: string;
} {
  const rapport =
    e.savingToCostRatio === null
      ? "-"
      : `×${String(e.savingToCostRatio).replace(".", ",")}`;
  const cout =
    e.humanixAnnualCost === 0
      ? "Coût Humanix : 0 €, offre gratuite"
      : `Coût Humanix : ${euros(e.humanixAnnualCost)} €/an TTC${
          e.humanixCostIsEstimate ? ", estimation d'une offre sur devis" : ""
        }`;
  return {
    rapport,
    pertesEvitees:
      e.grossAnnualSaving === 0
        ? "Pas de pertes évitées à ce stade : le score est au niveau de la référence ou en dessous"
        : `Pertes évitées estimées : ${euros(e.grossAnnualSaving)} €/an`,
    cout,
    gainNet: `Gain net estimé, coût déduit : ${euros(e.netAnnualGain)} €/an`,
    hypotheses: `Hypothèses : une équipe non formée a ${Math.round(
      e.baselineProbability * 100,
    )} % de risque d'incident par an, la vôtre ${Math.round(
      e.incidentProbability12m * 100,
    )} % à son score actuel ; un incident coûte en moyenne ${euros(
      e.estimatedIncidentCost,
    )} € à cette taille.`,
  };
}
