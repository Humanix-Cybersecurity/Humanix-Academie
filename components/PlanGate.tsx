// SPDX-License-Identifier: AGPL-3.0-or-later
// Bloc d'upsell affiche quand le plan du tenant ne couvre pas la feature.
// La vérification du plan est faite par les pages parent, qui decident
// d'afficher PlanGate ou non ; ici, seul le lien de demo depend de l'instance.
import Link from "next/link";
import LienVersDemo from "@/components/LienVersDemo";
import { estInstanceDemo, lienDemo } from "@/lib/demo-mode/lien-demo";
import { PLAN_LABEL, PLAN_EMOJI, type PlanId, type Feature } from "@/lib/plans";

const FEATURE_PITCH: Record<
  Feature,
  { title: string; benefits: string[]; emoji: string }
> = {
  api: {
    emoji: "🔌",
    title: "API REST publique",
    benefits: [
      "Récupère les données de progression dans ton SIEM, ton RSSI dashboard, ton MSP.",
      "Endpoints temps réel pour l'audit de conformité (NIS2, ANSSI).",
      "Authentification par clés API hashées (SHA-256), révocation 1-clic.",
    ],
  },
  phishing: {
    emoji: "🎣",
    title: "Campagnes de phishing simulé",
    benefits: [
      "Mesure ton taux de clic réel (pas un score théorique).",
      "Templates pré-validés (fausses factures, fraude au président, RIB).",
      "Page pédagogique dédiée si l'utilisateur tombe dans le panneau.",
    ],
  },
  challenges: {
    emoji: "🏆",
    title: "Challenges d'équipe",
    benefits: [
      "Compétition interne sur 7 ou 30 jours pour booster l'engagement.",
      "Classement par service, badges spéciaux pour les vainqueurs.",
      "Idéal pour le mois Cybersécurité d'octobre.",
    ],
  },
  incidents: {
    emoji: "🚨",
    title: "Cyber-Réflexe - Réponse à incident guidée",
    benefits: [
      "Workflow ANSSI/RGPD/NIS2 pas-à-pas dès la détection d'un incident.",
      "Brouillons pré-remplis pour notifier la CNIL (art. 33), l'ANSSI (NIS2 sous 72h) et informer les personnes concernées.",
      "Journal chronologique horodaté + RetEx structuré pour audit et assurance cyber.",
    ],
  },
  crisis_drill: {
    emoji: "🚨",
    title: "Exercice de crise en direct",
    benefits: [
      "Toute l'équipe traverse la même crise en même temps et vote manche après manche.",
      "Deux formats : éclair en collectif, ou table-top avec des rôles.",
      "Une attestation PDF à la fin, utile pour l'objectif 15 de ReCyF (exercices).",
    ],
  },
  phishing_ia: {
    emoji: "🤖",
    title: "Phishing personnalisé par IA souveraine (Mistral)",
    benefits: [
      "Génère 1 mail de phishing UNIQUE par employé en 1 batch (max 50 cibles).",
      "Adapté au service, au ton de l'attaquant et à un évènement contextuel (CSE, séminaire, deal).",
      "IA française Mistral - aucune donnée hors UE. Signaux faibles à débriefer fournis.",
    ],
  },
  vishing: {
    emoji: "📞",
    title: "Vishing IA souverain (voix piégée)",
    benefits: [
      "Génère des scripts de vishing pédagogiques avec Mistral (Paris) + lecture Piper TTS local.",
      "Stack 100 % FR/UE : aucune donnée envoyée à OpenAI ou autre provider hors UE (Cloud Act).",
      "Répond à la hausse du vishing : +442 % entre le premier et le second semestre 2024 (CrowdStrike, Global Threat Report 2025).",
    ],
  },
  smishing: {
    emoji: "📱",
    title: "Smishing IA souverain (SMS piégé)",
    benefits: [
      "Génère des SMS de smishing pédagogiques avec Mistral (Paris) - 5 templates (livreur, banque, impôts, 2FA, président).",
      "Stack 100 % FR/UE : aucune donnée envoyée hors UE. Détection PII automatique en entrée.",
      "Vecteur trop souvent oublié : SMS contourne les filtres email et bénéficie d'une confiance instinctive.",
    ],
  },
  quishing: {
    emoji: "🔳",
    title: "Quishing (QR code piégé physique)",
    benefits: [
      "4 templates d'affiches piégées prêts à imprimer : faux WiFi, faux menu, faux affichage RH/CSE, fausse amende ANTAI.",
      "Génération PDF souveraine offline (lib qrcode + react-pdf, 0 service externe). Un QR unique trackable par destinataire.",
      "Test physique unique : couvre la zone d'attaque la plus oubliée (parking, cafétéria, salles de réunion). Idéal pour le Cybermois ou avant une formation présentielle.",
    ],
  },
  marketplace: {
    emoji: "🛒",
    title: "Marketplace de modules contributeurs",
    benefits: [
      "Accède au catalogue de modules pédagogiques contribués par la communauté Humanix (validés par notre équipe).",
      "Publie tes propres modules en interne - éditeur intégré, médias inclus.",
      "Effet de levier collectif : tes pairs RSSI partagent leurs scénarios métier (BTP, santé, retail, finance).",
    ],
  },
  sso_enterprise: {
    emoji: "🔐",
    title: "SSO Entreprise (SAML 2.0 + SCIM v2)",
    benefits: [
      "Single Sign-On via Azure AD / Entra ID, Okta, Ping Identity, OneLogin (SAML 2.0).",
      "Provisioning automatique des comptes utilisateurs via SCIM v2 - création, mise à jour, désactivation en temps réel.",
      "Enforcement MFA hérité de ton IdP, conformité Zero Trust, audit trail complet pour CISO Assistant.",
    ],
  },
  multi_site: {
    emoji: "🏢",
    title: "Multi-établissements (gestion par filiale)",
    benefits: [
      "Sépare la gouvernance par site, filiale ou business unit dans une seule console.",
      "Dashboards isolés par établissement + vue groupe consolidée pour le RSSI corp.",
      "Adapté aux ETI, groupes multi-marques, collectivités multi-sites, franchises.",
    ],
  },
  white_label: {
    emoji: "🎨",
    title: "White-label (marque blanche complète)",
    benefits: [
      "Logo, couleurs, typographie et nom de domaine personnalisés (academie.tonentreprise.fr).",
      "Idéal pour les ESN qui revendent à leurs clients (programme Certified Partner).",
      "Idéal pour les groupes qui veulent une plateforme à leur image - interne ou externe.",
    ],
  },
  exposure_monitoring: {
    emoji: "🛡️",
    title: "Veille d'exposition des comptes salariés",
    benefits: [
      "Détecte les comptes de tes salariés apparaissant dans les fuites publiques (matching domaine).",
      "Boucle exposition → formation auto-assignée → suivi RSSI, avec validation humaine à chaque étape.",
      "Cadre RGPD strict : DPA art.28, AIPD et notice salariés requis ; détection seule, aucune donnée de tiers.",
    ],
  },
};

export default async function PlanGate({
  feature,
  currentPlan,
  requiredPlan,
}: {
  feature: Feature;
  currentPlan: PlanId;
  requiredPlan: PlanId;
}) {
  const pitch = FEATURE_PITCH[feature];
  const demo = lienDemo(await estInstanceDemo());
  return (
    <div className="card max-w-2xl mx-auto bg-gradient-to-br from-primary-50 via-white to-cyan-50 dark:from-slate-800 dark:via-slate-800 dark:to-slate-700 border-2 border-accent-500/30">
      <div className="text-center mb-6">
        <div className="text-6xl mb-3">{pitch.emoji}</div>
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-2">
          Inclus à partir de l'offre {PLAN_LABEL[requiredPlan]}{" "}
          {PLAN_EMOJI[requiredPlan]}
        </p>
        <h1 className="text-3xl font-extrabold text-primary-500 mb-2">
          {pitch.title}
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Ton offre actuelle : <strong>{PLAN_LABEL[currentPlan]}</strong>. Cette
          fonctionnalité est disponible dès{" "}
          <strong>{PLAN_LABEL[requiredPlan]}</strong>.
        </p>
      </div>

      <ul className="space-y-2 mb-6">
        {pitch.benefits.map((b, i) => (
          <li
            key={i}
            className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200"
          >
            <span className="text-accent-500 mt-0.5">✓</span>
            <span>{b}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link
          href="/tarifs"
          className="btn-primary text-sm py-3 px-5 text-center"
        >
          Voir les tarifs détaillés
        </Link>
        <LienVersDemo
          demo={demo}
          className="btn-secondary text-sm py-3 px-5 text-center"
        >
          Tester {PLAN_LABEL[requiredPlan]} en démo
        </LienVersDemo>
      </div>

      {demo && !demo.externe && (
        <p className="text-center text-xs text-gray-500 mt-4 italic">
          En mode démo : retourne sur /demo et choisis l'offre{" "}
          {PLAN_LABEL[requiredPlan]} pour débloquer.
        </p>
      )}
    </div>
  );
}
