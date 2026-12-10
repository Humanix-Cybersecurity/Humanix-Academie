// SPDX-License-Identifier: AGPL-3.0-or-later
// =============================================================================
// lib/business-impact-methodology.ts
//
// Source unique de la TRAÇABILITE financière du dashboard /admin/business.
// Pour chaque chiffre exposé, on documente :
//   - la formule mathématique
//   - les variables et leurs valeurs ce mois-ci
//   - ce qui est une HYPOTHESE de la simulation et ce qui est un chiffre publie
//   - des reperes publics, cites avec leur perimetre exact
//   - un argumentaire court et concret pour le COMEX
//
// REGLE : les baremes de la simulation (cout par taille, probabilite par
// score, probabilite de reference) sont des hypotheses d'Humanix. Aucune
// etude ne les donne, et ce fichier ne doit jamais le laisser croire. Une
// source n'entre dans SOURCES_VERIFIEES qu'apres lecture du document
// d'origine ; le chiffre, l'annee et le perimetre sont recopies tels quels.
// Derniere relecture des documents : 2026-12-10.
//
// Pourquoi : un chiffre financier sans traçabilité est ignoré (au mieux) ou
// rejeté (au pire) par un COMEX. Cette transparence est ce qui transforme
// "un dashboard cool" en "un outil de pilotage adopté".
// =============================================================================

import type { BusinessImpact } from "@/lib/business-impact";
import { lignesSimulation } from "@/lib/business-impact-economie";

export type MetricExplanation = {
  /** Titre court (correspond au libellé du hero) */
  title: string;
  /** Valeur formatée pour rappel ("35 000 €", "12%", "x4") */
  valueLabel: string;
  /** Formule mathématique en notation lisible */
  formula: string;
  /** Détail des variables avec leur valeur courante */
  variables: Array<{ name: string; value: string; explain?: string }>;
  /** Reperes publics : ils situent l'ordre de grandeur, ils ne calibrent rien */
  sources: Array<{ name: string; detail: string; url?: string }>;
  /** Phrase à reprendre tel quel en COMEX */
  comexPitch: string;
};

// -----------------------------------------------------------------------------
// REPERES PUBLICS VERIFIES
// -----------------------------------------------------------------------------

export const SOURCES_VERIFIEES = {
  anssiHygiene: {
    name: "ANSSI - Guide d'hygiène informatique, 42 mesures (version 2, 2017)",
    detail:
      "La première partie du guide est consacrée à la sensibilisation et à la formation : former les équipes opérationnelles, sensibiliser les utilisateurs, maîtriser les services externalisés. Le guide ne propose aucun score. Lien : version anglaise officielle.",
    url: "https://messervices.cyber.gouv.fr/documents-guides/guideline-for-a-healthy-information-system-in-42-measures_v2.pdf",
  },
  iso27001: {
    name: "ISO/IEC 27001:2022, mesure A.6.3",
    detail:
      "La mesure porte sur la sensibilisation, l'apprentissage et la formation à la sécurité de l'information. La norme ne fixe aucun seuil chiffré.",
  },
  cybermalveillance: {
    name: "Cybermalveillance.gouv.fr - baromètre TPE-PME 2025 (sondage OpinionWay)",
    detail:
      "16 % des entreprises de moins de 250 salariés déclarent avoir été victimes d'un ou plusieurs incidents de sécurité informatique (15 % en 2024), et 41 % parmi celles de 50 salariés et plus. L'hameçonnage est cité par 43 % des entreprises touchées. 588 entreprises interrogées en juin et juillet 2025.",
    url: "https://www.cybermalveillance.gouv.fr/medias/2025/10/Cybermalveillance-TPE-PME-2025-Rapport-Final.pdf",
  },
  hiscox: {
    name: "Rapport Hiscox sur la gestion des cyber-risques 2023 (Forrester)",
    detail:
      "En France, le coût médian des cyberattaques sur une année est de 15 000 € pour une entreprise attaquée, toutes tailles confondues. 53 % des entreprises françaises interrogées ont signalé au moins une attaque en 2022.",
    url: "https://hiscox.fr/sites/france/files/documents/CP_Hiscox_202310-Rapport_Cyber_readiness.pdf",
  },
  courDesComptes: {
    name: "Cour des comptes - La réponse de l'État aux cybermenaces sur les systèmes d'information civils (2025)",
    detail:
      "La Cour cite une enquête de l'ANSSI auprès des membres du CLUSIF (juin 2024) : une cyberattaque coûte en moyenne 466 000 € pour une TPE ou une PME. L'écart avec la médiane d'Hiscox montre à quel point le résultat dépend de l'échantillon.",
    url: "https://www.ccomptes.fr/sites/default/files/2025-06/20250616-S2025-0602-Reponse-de-l-Etat-aux-cybermenaces-sur-systemes-d-information-civils.pdf",
  },
  ibm: {
    name: "IBM - Cost of a Data Breach Report 2024 (Ponemon Institute)",
    detail:
      "Coût moyen d'une violation de données : 4,15 millions USD dans les organisations à haut niveau de formation des employés, 5,10 millions USD dans celles à bas niveau. 604 organisations dans 16 pays, violations de 2 100 à 113 000 enregistrements : ce n'est pas un périmètre PME, et c'est un écart observé, pas un effet démontré.",
    url: "https://www.ibm.com/downloads/documents/us-en/107a02e94948f4ec",
  },
} as const;

// -----------------------------------------------------------------------------
// SCORE COLLECTIF
// -----------------------------------------------------------------------------

export function explainCollectiveScore(
  impact: BusinessImpact,
): MetricExplanation {
  return {
    title: "Score collectif",
    valueLabel: `${impact.collectiveScore}/100`,
    formula: "moyenne pondérée des Risk Scores individuels",
    variables: [
      {
        name: "Risk Score individuel",
        value: "0–100 par collaborateur",
        explain:
          "Calculé à partir de la complétion des modules, du score aux quiz, de l'inactivité et des résultats de phishing simulé.",
      },
      {
        name: "Effectif retenu",
        value: `${impact.totalSeats} collaborateurs actifs`,
        explain:
          "Seuls les comptes activés et de rôle LEARNER ou MANAGER comptent. Admins exclus (pour ne pas biaiser).",
      },
    ],
    sources: [SOURCES_VERIFIEES.anssiHygiene, SOURCES_VERIFIEES.iso27001],
    comexPitch: `« Notre score humain cyber est de ${impact.collectiveScore}/100. C'est la moyenne du niveau de protection apporté par chaque collaborateur. C'est un indicateur interne : aucune norme ne fixe de seuil, et c'est son évolution d'un trimestre à l'autre qui compte. »`,
  };
}

// -----------------------------------------------------------------------------
// COÛT ATTENDU SUR 12 MOIS
// -----------------------------------------------------------------------------

export function explainExpectedAnnualLoss(
  impact: BusinessImpact,
): MetricExplanation {
  return {
    title: "Coût attendu sur 12 mois",
    valueLabel: `${impact.expectedAnnualLoss.toLocaleString("fr-FR")} €`,
    formula: "Coût moyen incident × Probabilité d'incident sur 12 mois",
    variables: [
      {
        name: "Coût moyen incident PME",
        value: `${impact.estimatedIncidentCost.toLocaleString("fr-FR")} €`,
        explain: `Pour une équipe de ${impact.totalSeats} pers. (hypothèse de la simulation, pas un chiffre d'étude : 18 k€ jusqu'à 10 pers., 35 k€ jusqu'à 50, 65 k€ jusqu'à 100, 120 k€ jusqu'à 250, 280 k€ au-delà. Les études publiées vont de 15 000 € à 466 000 € selon leur échantillon).`,
      },
      {
        name: "Probabilité incident sur 12 mois",
        value: `${Math.round(impact.incidentProbability12m * 100)}%`,
        explain: `Hypothèse de la simulation, lue sur le score collectif ${impact.collectiveScore}. Échelle : 4% si score ≥ 85 / 10% ≥ 70 / 20% ≥ 55 / 32% ≥ 40 / 45% si <40.`,
      },
    ],
    sources: [
      SOURCES_VERIFIEES.cybermalveillance,
      SOURCES_VERIFIEES.hiscox,
      SOURCES_VERIFIEES.courDesComptes,
    ],
    comexPitch: `« Sans action, la simulation donne ${impact.expectedAnnualLoss.toLocaleString("fr-FR")} € de coût attendu cyber sur 12 mois (probabilité × coût d'un incident pour une organisation de notre taille). Ces deux valeurs sont des hypothèses de simulation, pas des statistiques : c'est un ordre de grandeur pour décider, pas une prévision. »`,
  };
}

// -----------------------------------------------------------------------------
// ROI HUMANIX
// -----------------------------------------------------------------------------

export function explainRoi(impact: BusinessImpact): MetricExplanation {
  // Aucun calcul ici : les chiffres viennent de la simulation
  // (lib/business-impact-economie.ts), la meme que celle des ecrans.
  const l = lignesSimulation(impact);
  const eur = (n: number) => n.toLocaleString("fr-FR");

  return {
    title: "Économie ÷ coût (simulation)",
    valueLabel: l.rapport,
    formula:
      "(Pertes évitées estimées) / (Coût annuel Humanix). Le gain net, lui, est la différence : pertes évitées − coût.",
    variables: [
      {
        name: "Scénario de référence : équipe non formée",
        value: `${eur(impact.baselineExpectedLoss)} €/an`,
        explain: `Hypothèse de la simulation : ${Math.round(impact.baselineProbability * 100)} % de probabilité d'incident annuel × ${eur(impact.estimatedIncidentCost)} € de coût. Aucune étude publiée ne compare la fréquence des incidents entre équipes formées et non formées.`,
      },
      {
        name: "Votre scénario actuel",
        value: `${eur(impact.expectedAnnualLoss)} €/an`,
        explain: `Avec votre score collectif de ${impact.collectiveScore}, la probabilité d'incident annuelle retenue est de ${Math.round(impact.incidentProbability12m * 100)} %.`,
      },
      {
        name: "Pertes évitées estimées (avant coût Humanix)",
        value: `${eur(impact.grossAnnualSaving)} €/an`,
        explain: `Différence entre les deux scénarios, ramenée à zéro si votre score est sous la référence. C'est le numérateur du rapport.`,
      },
      {
        name: "Coût Humanix annuel",
        value: `${eur(impact.humanixAnnualCost)} €/an TTC`,
        explain: impact.humanixCostIsEstimate
          ? `Offre sur devis : estimation plancher pour ${impact.totalSeats} personnes, pas un prix.`
          : `Tarif public en engagement annuel pour ${impact.totalSeats} personnes. C'est le dénominateur du rapport.`,
      },
      {
        name: "Gain net estimé (après coût Humanix)",
        value: `${eur(impact.netAnnualGain)} €/an`,
        explain: `Pertes évitées moins coût. Un rapport de ×5 correspond à un gain net de quatre fois le coût, pas cinq.`,
      },
    ],
    sources: [SOURCES_VERIFIEES.ibm, SOURCES_VERIFIEES.cybermalveillance],
    comexPitch:
      impact.savingToCostRatio === null
        ? `« La simulation ne dégage pas encore de rapport économie ÷ coût : ${impact.humanixAnnualCost === 0 ? "notre offre est gratuite à cette taille" : "notre score collectif est au niveau de la référence ou en dessous"}. »`
        : `« Simulation : pour ${eur(impact.humanixAnnualCost)} € de programme cyber annuel, la simulation estime que nous évitons ${eur(impact.grossAnnualSaving)} € de pertes attendues, soit un rapport de ${l.rapport} et un gain net de ${eur(impact.netAnnualGain)} €. C'est une simulation sur hypothèses, pas une promesse. »`,
  };
}

// -----------------------------------------------------------------------------
// LIMITES MÉTHODOLOGIQUES (à afficher en bas, par honnêteté intellectuelle)
// -----------------------------------------------------------------------------

export const METHODOLOGY_LIMITATIONS = [
  "Le coût d'un incident par taille d'équipe est une **hypothèse de la simulation**, pas un chiffre d'étude. Les repères publiés vont de 15 000 € à 466 000 € selon l'échantillon : votre coût réel dépend de votre secteur et de votre dépendance au système d'information.",
  "La probabilité d'incident associée à chaque score, et celle du scénario de référence, sont aussi des **hypothèses**. Aucune étude publiée ne mesure la fréquence des incidents selon le niveau de formation des équipes d'une PME française.",
  "Le **rapport économie ÷ coût est une simulation**, pas une promesse contractuelle. Il sert à comparer des scénarios, pas à prévoir un montant.",
  "Notre score n'inclut **pas la dimension technique** (pare-feu, EDR, sauvegardes). Un programme cyber complet doit aussi traiter ces couches.",
  "Les chiffres sont **recalculés à chaque consultation** à partir des comptes de votre espace.",
];

// -----------------------------------------------------------------------------
// Helper : retourne TOUS les explainers d'un coup
// -----------------------------------------------------------------------------

export function buildAllExplanations(
  impact: BusinessImpact,
): MetricExplanation[] {
  return [
    explainCollectiveScore(impact),
    explainExpectedAnnualLoss(impact),
    explainRoi(impact),
  ];
}
