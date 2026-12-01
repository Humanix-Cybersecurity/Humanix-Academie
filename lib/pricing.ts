// SPDX-License-Identifier: AGPL-3.0-or-later
// La grille tarifaire Humanix Académie, telle que /tarifs l'affiche.
// Aligné sur le pivot mai 2026 - simplification a 4 paliers.
//
// Les MONTANTS viennent de lib/prix.ts, la table que le paiement Mollie lit
// aussi : le prix affiché est le prix prélevé. Les libellés (`display`,
// `saving`) restent écrits ici ; lib/prix-affiche-preleve.test.ts vérifie
// qu'ils citent bien ces montants.
//
// 4 paliers :
//   0. Community Edition  - self-host AGPL gratuit (n'a pas de tenant cloud)
//   1. Starter            - cloud, 0EUR free <=5 sieges, 19EUR/mois 6-15
//   2. Pro ⭐             - 3EUR/user/mois (16 a 250 sieges)
//   3. Enterprise         - sur devis (250+, multi-site, secteurs reglementes)

import type { PlanId } from "@/lib/plans";
import { PLAN_FREE_SEATS } from "@/lib/plans";
import {
  PLAN_PRICE_EUR_MONTHLY,
  PLAN_PRICE_EUR_MONTHLY_BILLED_ANNUALLY,
  PLAN_PRICE_PER_USER_EUR_MONTHLY,
  PLAN_PRICE_PER_USER_EUR_MONTHLY_BILLED_ANNUALLY,
} from "@/lib/prix";
import { LIBELLE_CATALOGUE } from "@/lib/catalogue-chiffres";

// Le palier "community" (self-host) n'est pas un PlanId tenant.
// On l'ajoute uniquement pour l'afficher dans la page /tarifs.
export type TierId = PlanId | "community";

export type PricingTier = {
  id: TierId;
  name: string;
  tagline: string;
  emoji: string;
  /** Self-host AGPL : pas de tenant cloud, redirige vers GitHub */
  selfHostOnly?: boolean;
  /** Forever-free cloud : pas de CB demandée jusqu'a freeUnderSeats inclus */
  freeForever?: boolean;
  /** Combien de sieges sont gratuits avant facturation (0 si plan paye des le 1er user) */
  freeUnderSeats?: number;
  pricing: {
    monthly: {
      display: string;
      amount: number | null;
      unit?: "forfait" | "user" | "free";
    };
    annual: {
      display: string;
      amount: number | null;
      unit?: "forfait" | "user" | "free";
      saving?: string;
    };
  };
  seats: { min: number; max: number | null };
  highlight?: boolean;
  features: string[];
  cta: {
    label: string;
    type: "subscribe" | "contact" | "github" | "signup-free";
  };
};

export const TIERS: PricingTier[] = [
  {
    id: "community",
    name: "Community Edition",
    tagline: "Code libre AGPLv3 · self-host · pour devs et ESN",
    emoji: "🌐",
    selfHostOnly: true,
    pricing: {
      monthly: { display: "0 €", amount: 0, unit: "free" },
      annual: { display: "0 €", amount: 0, unit: "free" },
    },
    seats: { min: 1, max: null },
    // Top 10 features (le detail complet est dans le tableau comparatif).
    features: [
      "Code source complet AGPLv3 (GitHub)",
      "Plateforme Next.js multi-tenant",
      "5 modules de base cyber (MFA, phishing, RGPD, sauvegarde…)",
      "Mascotte évolutive + console dirigeant",
      "Connecteur CISO Assistant + format OSCAL",
      "Webhooks compatibles Sentinel/Splunk/Sekoia",
      "MCP Server agents IA (Claude/Mistral/GPT)",
      "Pack NIS2 lite (templates registres)",
      "Mises à jour à votre rythme",
      "Communauté Discord + GitHub",
    ],
    cta: { label: "Voir le code sur GitHub", type: "github" },
  },
  {
    id: "starter",
    name: "Starter",
    tagline: "TPE 1-15 personnes · gratuit jusqu'à 5 utilisateurs",
    emoji: "⚡",
    freeForever: true,
    freeUnderSeats: PLAN_FREE_SEATS.starter, // 5
    pricing: {
      monthly: {
        display: "Gratuit jusqu'à 5 · puis 19 €/mois",
        amount: PLAN_PRICE_EUR_MONTHLY.starter,
        unit: "forfait",
      },
      annual: {
        display: "Gratuit jusqu'à 5 · puis 15 €/mois",
        amount: PLAN_PRICE_EUR_MONTHLY_BILLED_ANNUALLY.starter,
        unit: "forfait",
        saving: "−21 % engagement annuel",
      },
    },
    seats: { min: 1, max: 15 },
    // Top 10 features (detail complet dans le tableau comparatif).
    features: [
      "Gratuit jusqu'à 5 utilisateurs (sans CB, sans engagement)",
      "Forfait 19 €/mois 6-15 utilisateurs (résiliable à tout moment)",
      "4 saisons cyber complètes (phishing, MFA, données, télétravail)",
      "Librairie micro-learning incluse",
      "Mascotte évolutive + boutique",
      "Console dirigeant complète",
      "Export rapport de conformité PDF",
      "Webhooks Slack / Teams / Email natifs",
      "Hébergement France (RGPD-compliant)",
      "Support email (< 48h ouvrées)",
    ],
    cta: { label: "Créer mon compte gratuit", type: "signup-free" },
  },
  {
    id: "pro",
    name: "Pro",
    tagline:
      "Le standard PME - tout le contenu, tous les connecteurs souverains",
    emoji: "🚀",
    highlight: true,
    pricing: {
      monthly: {
        display: "3 €/utilisateur/mois",
        amount: PLAN_PRICE_PER_USER_EUR_MONTHLY.pro,
        unit: "user",
      },
      annual: {
        display: "2,50 €/utilisateur/mois",
        amount: PLAN_PRICE_PER_USER_EUR_MONTHLY_BILLED_ANNUALLY.pro,
        unit: "user",
        saving: "−17 % engagement annuel",
      },
    },
    seats: { min: 16, max: 250 },
    // Top 10 features (detail complet - 25+ items - dans le tableau comparatif).
    features: [
      `Tout le catalogue : ${LIBELLE_CATALOGUE} + nouveautés mensuelles`,
      "SSO Microsoft 365 + Google + SCIM v2 (Entra/Okta)",
      "Score de risque humain temps réel + certificats PDF",
      "Phishing / Vishing / Smishing / Quishing IA souverains Mistral 🇫🇷",
      "Marketplace de modules (officiels + communauté)",
      "API REST illimitée + Webhooks signés HMAC",
      "Connecteurs SIEM (Sentinel, Splunk, CEF QRadar/Sekoia/Elastic)",
      "IA Coach personnalisé + Cyber-Réflexe incidents",
      "Hub conformité multi-référentiels + Multi-établissements",
      "Customer Success Manager dédié + chat prioritaire",
    ],
    cta: { label: "S'abonner", type: "subscribe" },
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Multi-sites, secteurs réglementés, exigences élevées (250+)",
    emoji: "👑",
    pricing: {
      monthly: { display: "Sur devis", amount: null },
      annual: { display: "Sur devis", amount: null },
    },
    seats: { min: 251, max: null },
    // Top 10 features (detail complet dans le tableau comparatif).
    features: [
      "Tout l'offre Pro, et en plus :",
      "Self-host avec support pro inclus",
      "Multi-tenant (gestion par filiale ou site)",
      "Option hébergement SecNumCloud",
      "Marque blanche complète + portail revendeur multi-clients",
      "Veille des fuites de données salariés (RSSI · encadré DPA)",
      "Connecteurs souverains 🇫🇷 (Sekoia, HarfangLab, Mailinblack)",
      "Objectif de disponibilité 99,9 %",
      "Support prioritaire + accompagnement DPO",
      "Onboarding sur site + ateliers présentiels",
      "Accès direct fondateur",
    ],
    cta: { label: "Nous contacter", type: "contact" },
  },
];

export type AddOn = {
  id: string;
  name: string;
  emoji: string;
  description: string;
  price: { display: string; details: string };
  features: string[];
};

export const ADD_ONS: AddOn[] = [
  {
    id: "managed",
    name: "Pack Managed Service",
    emoji: "🤝",
    description:
      "Pour les PME qui veulent un accompagnement humain en plus de la plateforme.",
    price: {
      display: "+ 990 €/an HT",
      details: "S'ajoute à n'importe quel abonnement payant",
    },
    features: [
      "Audit de maturité cyber humaine initial (1 jour)",
      "Onboarding accompagné par expert Humanix (3 sessions)",
      "4 ateliers live trimestriels (visio ou présentiel)",
      "Revue de conformité semestrielle",
      "Réponse prioritaire aux incidents (< 1 h ouvrée)",
      "Rapport annuel de progression rédigé pour ton COMEX",
    ],
  },
  {
    id: "audit-pentest",
    name: "Pack Audit + Pentest (baseline)",
    emoji: "🛡️",
    description:
      "Un point de départ technique pour situer ton niveau réel, en complément de la plateforme. Volontairement cadré : on regarde l'essentiel, et on approfondit si besoin.",
    price: {
      display: "+ 2 400 €/an HT",
      details: "En pack avec un abonnement, dès Pro",
    },
    features: [
      "Reconnaissance + scan de la surface d'exposition externe",
      "Pentest d'entrée (boîte noire) sur le périmètre public convenu",
      "Rapport exécutif + technique avec findings priorisés",
      "Restitution en visio avec ton équipe",
      "Si la reco révèle des points sensibles : pentest approfondi proposé en option",
    ],
  },
  {
    id: "formation-qualiopi",
    name: "Pack Formation Qualiopi",
    emoji: "🎓",
    description:
      "Formation collective certifiante en cybersécurité humaine, animée par Humanix-Cybersecurity en partenariat avec un organisme de formation certifié Qualiopi. Éligible CPF, OPCO, plan de développement des compétences, FIFPL.",
    price: {
      display: "+ 1 800 €/session HT",
      details:
        "8 personnes max · hors frais déplacement, hôtel, restauration formateur (refacturés au coût réel sur justificatifs si présentiel hors visio)",
    },
    features: [
      "2 jours (14h) en présentiel ou visio synchrone",
      "Maximum 8 participants par session (pour interactivité)",
      "Programme co-construit avec un partenaire Qualiopi",
      "Support pédagogique imprimé + versions numériques",
      "Évaluations diagnostique / formative / sommative",
      "Attestation Qualiopi + certificat individuel signé",
      "Éligible CPF, OPCO, plan de formation, FIFPL",
      "Convention de formation fournie en amont",
      "Bilan pédagogique et financier post-session",
      "Programme adaptable à ton secteur (BTP, santé, retail, services, industrie)",
    ],
  },
];

/**
 * Calcul du prix mensuel attendu pour une équipe de N personnes.
 * Sélectionne le tier "cloud" approprié selon le volume.
 *
 * Cas particulier Starter : free jusqu'a 5 sieges, 19EUR forfait au-dela.
 */
export function calculateMonthlyPrice(
  seats: number,
  billing: "monthly" | "annual",
): {
  tier: PricingTier;
  total: number;
  perUser: number;
  isQuote: boolean;
  isFree: boolean;
} {
  // On exclut Community Edition (self-host) du matching cloud
  const cloudTiers = TIERS.filter((t) => !t.selfHostOnly);
  const tier =
    cloudTiers.find(
      (t) =>
        seats >= t.seats.min && (t.seats.max === null || seats <= t.seats.max),
    ) ?? cloudTiers[cloudTiers.length - 1];

  // Cas free-under-seats : Starter gratuit jusqu'a freeUnderSeats inclus.
  if (tier.freeUnderSeats && seats <= tier.freeUnderSeats) {
    return { tier, total: 0, perUser: 0, isQuote: false, isFree: true };
  }

  const p = tier.pricing[billing];
  if (p.amount === null) {
    return { tier, total: 0, perUser: 0, isQuote: true, isFree: false };
  }
  if (p.unit === "free" || p.amount === 0) {
    return { tier, total: 0, perUser: 0, isQuote: false, isFree: true };
  }
  if (p.unit === "forfait") {
    return {
      tier,
      total: p.amount,
      perUser: p.amount / seats,
      isQuote: false,
      isFree: false,
    };
  }
  const total = p.amount * seats;
  return { tier, total, perUser: p.amount, isQuote: false, isFree: false };
}
