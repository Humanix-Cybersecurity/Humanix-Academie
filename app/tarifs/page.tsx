// SPDX-License-Identifier: AGPL-3.0-or-later
// Page tarifs publique - refonte cosy mai 2026 (pivot open core service-led).
// Cf. Pack_Lancement_Solo/05_Pivot_OSS_Mai_2026/05_PRICING_VOLUME.md
//
// 4 paliers : Community Edition (self-host) · Starter · Pro ⭐ · Enterprise.
// Pivot vers 4 paliers en mai 2026 (avant : 6 paliers, jugés trop complexes
// par les utilisateurs).
//
// Refonte cosy mai 2026 :
//  - Hero HexBackdrop avec sous-titre "notre conviction tarifaire"
//  - Section "Pourquoi" : palette 6 saisons cyclees sur les 9 cartes
//  - Cards palette adoucie sur les paliers + cascade slide-up
//  - Citation finale "Hex veille" qui resume le pari editorial
//  - Vocabulaire transforme : "score" reste car c'est tabular, mais ROI
//    perd "sans bullshit" pour "sans embellir" + pas d'urgence martelee
import type { ReactNode } from "react";
import Link from "next/link";
import { TIERS, ADD_ONS } from "@/lib/pricing";
import {
  CATALOGUE_CHIFFRES,
  LIBELLE_CATALOGUE,
} from "@/lib/catalogue-chiffres";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import type { PlanId } from "@/lib/plans";
import PricingSimulator from "@/components/PricingSimulator";
import HexBackdrop from "@/components/HexBackdrop";
import PricingCarousel from "@/components/PricingCarousel";
import LienVersDemo from "@/components/LienVersDemo";
import { estInstanceDemo, lienDemo } from "@/lib/demo-mode/lien-demo";
import {
  SoftwareApplicationJsonLd,
  FaqJsonLd,
  BreadcrumbJsonLd,
} from "@/lib/seo/jsonld";

const META_TITLE = "Tarifs cybersécurité 2026 - Humanix Académie";
const META_DESCRIPTION = `Sensibilisation cybersécurité française open source AGPL : ${CATALOGUE_CHIFFRES.saisons} saisons, ${CATALOGUE_CHIFFRES.modules} modules. Self-host gratuit à vie. Cloud souverain France gratuit jusqu'à 5 utilisateurs, puis 19 €/mois ou 3 €/utilisateur. 4 paliers sans engagement, RGPD by design, aligné NIS2/ANSSI. Marque blanche et revendeur en Enterprise.`;

export const metadata = {
  title: META_TITLE,
  description: META_DESCRIPTION,
  alternates: { canonical: "/tarifs" },
  openGraph: {
    title: META_TITLE,
    description: META_DESCRIPTION,
    type: "website",
    url: "/tarifs",
    images: [
      { url: "/logo-humanix-academie-512.png", width: 512, height: 512 },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: META_TITLE,
    description: META_DESCRIPTION,
    images: ["/logo-humanix-academie-512.png"],
  },
};

// FAQ pour les rich snippets Google (FAQPage schema). Les questions/reponses
// ci-dessous DOIVENT correspondre au contenu visible sur la page (section
// "Questions frequentes" plus bas) - sinon Google flag pour spam. Cf.
// https://developers.google.com/search/docs/appearance/structured-data/faqpage
const PRICING_FAQ = [
  {
    question: "C'est trop pas cher, ça m'inspire pas confiance",
    answer:
      "Notre code est en open source sur GitHub, vous pouvez l'auditer ligne par ligne. Notre équipe vit de l'expertise et de l'accompagnement (audit, formation, RSSI externalisé), pas du hold-up sur les abonnements SaaS. Le prix bas est un choix politique : la cybersécurité ne doit pas être un luxe.",
  },
  {
    question: "Pourquoi gratuit en self-host si vous êtes sérieux ?",
    answer:
      "C'est exactement le modèle de CISO Assistant (intuitem), OpenCTI (Filigran), Centreon, Wazuh. Open source = plateforme libre + service expert payant. Modèle éprouvé qui finance durablement le développement.",
  },
  {
    question: "Comment tester avant de payer ?",
    answer:
      "Pas d'essai gratuit sur les paliers payants : la démo en ligne (comptes pré-remplis, données fictives) couvre déjà ce besoin. Le plan Starter est gratuit jusqu'à 5 sièges (forever-free, sans CB), puis 19 €/mois forfait jusqu'à 15 sièges. Au-delà : Pro à 3 €/utilisateur/mois (mensuel sans engagement ou annuel −17 %).",
  },
  {
    question: "Mes données sont-elles hébergées en France ?",
    answer:
      "Hébergement en France (Scaleway, Paris) pour toute la plateforme, tous paliers confondus. Option SecNumCloud disponible en Enterprise.",
  },
  {
    question: "Que se passe-t-il en cas de désinstallation ?",
    answer:
      "Tes données restent accessibles 30 jours pour export complet (RGPD). Au-delà, suppression définitive avec attestation. Les certificats individuels déjà émis restent valables.",
  },
  {
    question: "Y aura-t-il des hausses de prix dans 6 mois ?",
    answer:
      "La grille de mai 2026 est garantie pour 12 mois minimum. Les clients déjà inscrits gardent leur tarif lock-in à vie (grand-fathering). Toute évolution sera annoncée 60 jours en avance.",
  },
  {
    question: "Quel est l'engagement contractuel ?",
    answer:
      "Aucun engagement minimum sur Cloud. Tu peux résilier à tout moment depuis ta console, prorata jour exact. Engagement annuel = remise −17 à −21 %, totalement optionnel.",
  },
  {
    question:
      "Quelle différence avec votre concurrent intuitem (CISO Assistant) ?",
    answer:
      "Aucune, on est complémentaires. CISO Assistant fait la conformité (registres, contrôles, preuves). Humanix fait la sensibilisation humaine (modules, gamification, phishing). Notre intégration native exporte les preuves Humanix vers CISO Assistant.",
  },
  {
    question: "Proposez-vous la marque blanche ou un programme revendeur ?",
    answer:
      "Oui, en Enterprise. Vous déployez la plateforme sous votre marque (logo, couleurs, sous-domaine, emails, certificats). Le programme revendeur permet en plus de créer et gérer des espaces clients, chacun sous sa propre marque, avec cascade automatique de la vôtre - pensé pour les ESN, MSSP et cabinets de conseil.",
  },
];

// Offres SoftwareApplication exposees a Google : permet l'affichage du
// badge "Logiciel" + price range dans les SERPs.
const PRICING_OFFERS = [
  {
    name: "Community Edition (self-host)",
    priceCurrency: "EUR",
    price: 0,
    description: "AGPLv3, illimité, aucun appel maison.",
  },
  {
    name: "Starter (cloud souverain)",
    priceCurrency: "EUR",
    price: 19,
    description: "Forfait mensuel, jusqu'à 15 sièges (gratuit jusqu'à 5).",
  },
  {
    name: "Pro (cloud souverain)",
    priceCurrency: "EUR",
    price: 3,
    description:
      "3 €/utilisateur/mois, 16 à 250 sièges, IA souveraine incluse.",
  },
  {
    name: "Enterprise (instance dédiée)",
    priceCurrency: "EUR",
    price: 0,
    description:
      "Sur devis : instance dédiée, SLA renforcé, SCIM/SAML, marque blanche et revendeur.",
  },
];

type BillingCycle = "monthly" | "annual";

export default async function TarifsPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string }>;
}) {
  const params = await searchParams;
  const billing: BillingCycle =
    params.billing === "annual" ? "annual" : "monthly";

  // Auth context : si l'utilisateur est connecte ET qu'il est ADMIN d'un
  // tenant (i.e. il peut souscrire), on lui montre quel est son plan actuel
  // sur les cards (badge "Plan actuel") et on adapte les CTA d'upgrade
  // pour le diriger vers /admin/billing au lieu de /souscrire (qui est le
  // flow anonyme et tenterait de creer un 2eme tenant).
  const session = await auth();
  let currentPlan: PlanId | null = null;
  if (session?.user?.tenantId) {
    const tenant = await db.tenant.findUnique({
      where: { id: session.user.tenantId },
      select: { plan: true },
    });
    currentPlan = (tenant?.plan as PlanId | undefined) ?? null;
  }

  const demo = lienDemo(await estInstanceDemo());

  return (
    <main id="main-content" className="overflow-x-hidden animate-fadeIn">
      {/* SEO : Schema.org markup pour Google. SoftwareApplication active le
          badge "Logiciel" + l'affichage du price range. FAQPage genere
          l'accordeon FAQ visible dans la SERP. BreadcrumbList remplace l'URL
          brute par un fil d'Ariane. Cf. lib/seo/jsonld.tsx. */}
      <SoftwareApplicationJsonLd url="/tarifs" offers={PRICING_OFFERS} />
      <FaqJsonLd items={PRICING_FAQ} />
      <BreadcrumbJsonLd
        items={[
          { name: "Accueil", path: "/" },
          { name: "Tarifs", path: "/tarifs" },
        ]}
      />
      {/* =====================================================================
          1. HERO - invitation cosy a la lecture des prix
          ===================================================================== */}
      <HexBackdrop intensity="soft" className="bg-humanix-soft">
        <section
          aria-labelledby="hero-title"
          className="max-w-5xl mx-auto px-4 pt-12 pb-10 sm:pt-16 sm:pb-12 text-center"
        >
          <p className="text-xs sm:text-sm uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
            Notre conviction tarifaire · sans embellir
          </p>
          <h1
            id="hero-title"
            className="font-display text-4xl sm:text-6xl font-extrabold text-primary-500 dark:text-accent-300 leading-[1.05] mb-4 animate-slide-up"
            style={{ animationDelay: "100ms" }}
          >
            La cybersécurité,{" "}
            <span className="text-accent-500">accessible.</span>
          </h1>
          <p
            className="text-lg sm:text-xl text-gray-700 dark:text-gray-200 max-w-2xl mx-auto leading-relaxed animate-slide-up"
            style={{ animationDelay: "220ms" }}
          >
            Self-host gratuit à vie sous AGPLv3, ou cloud souverain à partir de
            0 €. Pas de tarif à quatre chiffres, pas d'engagement piège, pas de
            jargon. Le prix est un choix politique - celui de ne laisser
            personne au bord du chemin.
          </p>
          <div
            className="flex flex-wrap justify-center gap-2 text-xs mt-6 animate-fadeIn"
            style={{ animationDelay: "340ms" }}
          >
            <Trust>🇫🇷 Code open source AGPL</Trust>
            <Trust>🛡️ RGPD-compliant native</Trust>
            <Trust>📋 Aligné NIS2 et ANSSI</Trust>
            <Trust>🌐 Connecteur CISO Assistant</Trust>
            <Trust>🎨 Marque blanche dispo</Trust>
            <Trust>♻️ Forever-free 5 sièges</Trust>
          </div>
        </section>
      </HexBackdrop>

      <div className="max-w-6xl mx-auto px-4 py-10 sm:py-12">
        {/* =====================================================================
          2. AUDIT FLASH CTA - invitation, pas urgence
          ===================================================================== */}
        <section
          className="mb-12 animate-slide-up"
          style={{ animationDelay: "100ms" }}
          aria-labelledby="audit-cta-title"
        >
          <div className="rounded-3xl bg-gradient-to-br from-accent-500 to-primary-500 text-white p-6 sm:p-10 shadow-xl relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute -top-8 -right-6 text-[140px] opacity-10 select-none pointer-events-none rotate-12"
            >
              🌱
            </div>
            <div className="flex flex-col sm:flex-row items-center gap-6 relative">
              <div className="text-6xl" aria-hidden="true">
                🎯
              </div>
              <div className="flex-1 text-center sm:text-left">
                <p className="text-xs uppercase tracking-[0.25em] opacity-80 font-bold mb-1">
                  Photo claire · 5 minutes · gratuit
                </p>
                <h2
                  id="audit-cta-title"
                  className="font-display text-2xl sm:text-3xl font-extrabold mb-2"
                >
                  Tu hésites entre nos offres ?
                </h2>
                <p className="opacity-90 mb-4 leading-relaxed">
                  Notre <strong>audit cyber flash</strong> donne une photo
                  claire de la maturité humaine de ton organisation, en 15
                  questions bienveillantes. Rapport PDF à la fin, recommandation
                  personnalisée - sans pression.
                </p>
                <Link
                  href="/audit-flash"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white text-primary-500 font-bold hover:scale-105 transition shadow-md"
                >
                  Démarrer l'audit · 5 min →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================================
          SIMULATEUR - gardé, branché sur la nouvelle grille
          ===================================================================== */}
        <section className="mb-16">
          <div className="card bg-gradient-to-br from-primary-50 via-white to-cyan-50 dark:from-slate-900 dark:via-slate-900 dark:to-cyan-950/40 border-2 border-accent-500/30">
            <PricingSimulator />
          </div>
        </section>

        {/* =====================================================================
          DEUX FACONS DE COMMENCER - leve la confusion apprenant vs organisation.
          Point crucial : "s'inscrire" (/inscription) = compte apprenant SANS
          console ; "creer un espace" (/signup) = tu deviens ADMIN avec la
          console. Les 2 sont gratuits sans CB.
          ===================================================================== */}
        <section className="mb-16" aria-labelledby="deux-parcours-title">
          <div className="text-center mb-6">
            <h2
              id="deux-parcours-title"
              className="text-3xl font-extrabold text-primary-500 mb-2"
            >
              Deux façons de commencer
            </h2>
            <p className="text-gray-600 dark:text-gray-300">
              Choisis ton point d&apos;entrée. Les deux sont gratuits, sans
              carte bancaire.
            </p>
          </div>
          <div className="grid md:grid-cols-2 gap-4 max-w-4xl mx-auto">
            {/* Parcours apprenant (individuel) */}
            <div className="rounded-3xl border-2 border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 flex flex-col">
              <div className="text-4xl mb-3" aria-hidden="true">
                🎓
              </div>
              <h3 className="font-display text-xl font-extrabold text-primary-600 dark:text-accent-200 mb-1">
                J&apos;apprends, pour moi
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed mb-4 flex-1">
                Un compte apprenant gratuit. Tu suis les parcours pour toi, en
                solo ou avec tes proches. Pas de gestion d&apos;équipe, pas de
                console : juste toi et ta progression.
              </p>
              <Link
                href="/inscription"
                className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-gray-200 dark:border-slate-700 hover:border-accent-400 font-bold px-5 py-3 transition-colors"
              >
                Créer mon compte apprenant →
              </Link>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
                Gratuit, sans carte bancaire.
              </p>
            </div>
            {/* Parcours organisation (mis en avant) */}
            <div className="rounded-3xl border-2 border-accent-400 dark:border-accent-600 bg-accent-50/50 dark:bg-accent-950/20 p-6 flex flex-col relative">
              <span className="absolute top-4 right-4 text-xs font-bold px-3 py-1 rounded-full bg-accent-500 text-white">
                Console admin incluse
              </span>
              <div className="text-4xl mb-3" aria-hidden="true">
                🏢
              </div>
              <h3 className="font-display text-xl font-extrabold text-primary-600 dark:text-accent-200 mb-1">
                Je déploie pour mon organisation
              </h3>
              <p className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed mb-4 flex-1">
                Tu crées l&apos;espace de ta structure et tu en deviens
                l&apos;administrateur : console d&apos;admin, invitation de ton
                équipe, tableaux de bord, suivi de conformité.{" "}
                <strong>Gratuit jusqu&apos;à 5 personnes</strong>, sans CB.
              </p>
              <Link
                href="/signup?plan=starter"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-500 hover:bg-primary-600 text-white font-bold px-5 py-3 shadow-md transition-colors"
              >
                Créer mon espace gratuit →
              </Link>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
                Tu deviens administrateur · forever-free jusqu&apos;à 5 sièges.
              </p>
            </div>
          </div>
          <p className="text-center text-sm text-gray-500 dark:text-gray-400 mt-4">
            Les offres ci-dessous détaillent le parcours organisation.
          </p>
        </section>

        {/* =====================================================================
          4 PALIERS - rendu via PricingCarousel (client component)
          - Mobile : stack vertical
          - >= md  : carousel 3-visibles avec navigation arrows + dots
          - Defaut : Starter au centre, CE / Pro en transparence laterale,
            Enterprise hors ecran (accessible via fleche droite)
          ===================================================================== */}
        <section className="mb-16">
          <div className="text-center mb-6">
            <h2 className="text-3xl font-extrabold text-primary-500 mb-2">
              Choisis ton offre
            </h2>
            <p className="text-gray-600">
              Self-host libre ou cloud managé. Tu peux changer à tout moment,
              sans pénalité.
            </p>
          </div>

          {/* === Toggle mensuel / annuel === */}
          <div className="flex justify-center mb-8">
            <div
              role="tablist"
              aria-label="Choix de la facturation"
              className="inline-flex items-center gap-1 rounded-2xl border-2 border-gray-200 bg-white p-1 shadow-sm"
            >
              <Link
                role="tab"
                aria-selected={billing === "monthly"}
                href="/tarifs?billing=monthly"
                scroll={false}
                className={`px-4 sm:px-5 py-2 rounded-xl text-sm font-bold transition-colors ${
                  billing === "monthly"
                    ? "bg-primary-500 text-white shadow-sm"
                    : "text-gray-700 hover:text-primary-500"
                }`}
              >
                Mensuel · sans engagement
              </Link>
              <Link
                role="tab"
                aria-selected={billing === "annual"}
                href="/tarifs?billing=annual"
                scroll={false}
                className={`relative px-4 sm:px-5 py-2 rounded-xl text-sm font-bold transition-colors ${
                  billing === "annual"
                    ? "bg-primary-500 text-white shadow-sm"
                    : "text-gray-700 hover:text-primary-500"
                }`}
              >
                Annuel
                <span
                  className={`ml-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    billing === "annual"
                      ? "bg-white dark:bg-white text-primary-600"
                      : "bg-success/10 text-success dark:text-emerald-400"
                  }`}
                >
                  jusqu&apos;à −21 %
                </span>
              </Link>
            </div>
          </div>

          <PricingCarousel
            tiers={TIERS}
            billing={billing}
            currentPlan={currentPlan}
          />

          <p className="text-xs text-center text-gray-500 mt-8">
            Tous les prix sont TTC, TVA française 20 % incluse : le prix affiché
            est le prix prélevé. Vente directe sans essai gratuit (la{" "}
            <LienVersDemo demo={demo} className="underline" sansDemo="démo">
              démo
            </LienVersDemo>{" "}
            remplit ce rôle). Mensuel résiliable à tout moment, annuel =
            engagement 12 mois.
          </p>
          <p className="text-xs text-center text-gray-500 mt-2 hidden md:block">
            Cliquez sur un palier ou utilisez les flèches ‹ › pour le mettre en
            avant.
          </p>
        </section>

        {/* =====================================================================
          ADD-ONS
          ===================================================================== */}
        <section className="mb-16">
          <div className="text-center mb-8">
            <h2 className="text-3xl font-extrabold text-primary-500 mb-2">
              Options additionnelles
            </h2>
            <p className="text-gray-600">
              À combiner avec n'importe quel palier payant.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {ADD_ONS.map((a) => (
              <div
                key={a.id}
                className="card border border-amber-200 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-900/15"
              >
                <div className="flex items-start gap-4 mb-3">
                  <span className="text-4xl shrink-0">{a.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-lg font-bold text-primary-500">
                      {a.name}
                    </h3>
                    <p className="text-sm text-gray-600 mt-0.5">
                      {a.description}
                    </p>
                  </div>
                </div>
                <p className="text-right">
                  <span className="font-extrabold text-amber-700 dark:text-amber-300">
                    {a.price.display}
                  </span>
                  <span className="block text-[10px] text-gray-500">
                    {a.price.details}
                  </span>
                </p>
                <ul className="space-y-1 text-sm mt-3 pt-3 border-t border-amber-200/50">
                  {a.features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-amber-600 mt-0.5">→</span>
                      <span className="text-gray-700">{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* =====================================================================
          POURQUOI HUMANIX - palette 6 saisons cyclees, animation cascade
          ===================================================================== */}
        <section className="mb-16">
          <div className="text-center mb-8">
            <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
              Notre lecture du marche
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 mb-2 leading-tight">
              Pourquoi Humanix ?
            </h2>
            <p className="text-gray-600 dark:text-gray-300 max-w-xl mx-auto">
              9 raisons structurelles, pas 9 arguments marketing.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                emoji: "🌐",
                title: "Open source AGPLv3",
                text: "Code complet sur GitHub. Audite-le, fork-le, héberge-le. Zéro boîte noire, transparence totale.",
              },
              {
                emoji: "🇫🇷",
                title: "Souverain par défaut",
                text: "Conçu, hébergé et opéré en France. Conformité RGPD/NIS2 native. Pas de Cloud Act au menu.",
              },
              {
                emoji: "🤝",
                title: "Intégré à l'écosystème",
                text: "Connecteur natif CISO Assistant (intuitem). Format OSCAL standard. Webhooks Sentinel/Splunk/Sekoia.",
              },
              {
                emoji: "🎮",
                title: "Ludique pour de vrai",
                text: "Mascotte évolutive, boutique, challenges entre services, badges. Les collaborateurs reviennent par envie.",
              },
              {
                emoji: "⚡",
                title: "Deployable en 30 minutes",
                text: "Pas de chef de projet, pas de SSO obligatoire, pas de 3 semaines de mise en place. Import CSV, c'est parti.",
              },
              {
                emoji: "📊",
                title: "Score de risque humain",
                text: "Mesure objective, en temps réel, par collaborateur et par service. Ce que ton assureur cyber demande.",
              },
              {
                emoji: "🎨",
                title: "Marque blanche & revendeur",
                text: "Déploie la plateforme sous ta marque (logo, couleurs, sous-domaine). Le mode revendeur gère des espaces clients en cascade - ESN, MSSP, cabinets de conseil.",
              },
              {
                emoji: "🦊",
                title: "Une mascotte qui te parle",
                text: "Hex t'accompagne, te coache, te félicite. Pas un chatbot froid. Un compagnon de progression.",
              },
              {
                emoji: "💰",
                title: "Volume plutôt que rente",
                text: "3 €/user/mois en Pro. 5 à 10x moins cher que les acteurs US. Volume > 30 grosses boîtes.",
              },
            ].map((diff, idx) => (
              <DiffCard
                key={diff.title}
                emoji={diff.emoji}
                title={diff.title}
                text={diff.text}
                paletteIndex={idx}
              />
            ))}
          </div>
        </section>

        {/* =====================================================================
          COMPARATIF DÉTAILLÉ - 4 paliers
          ===================================================================== */}
        <section className="mb-16">
          <div className="text-center mb-8">
            <h2 className="text-3xl font-extrabold text-primary-500 mb-2">
              Comparaison détaillée
            </h2>
            <p className="text-gray-600">
              Ce qui est inclus, ce qui ne l'est pas.
            </p>
          </div>
          <div className="overflow-x-auto card p-0">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Comparaison detaillee des paliers tarifaires
              </caption>
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left p-4 font-bold text-primary-500 sticky left-0 bg-gray-50 z-10">
                    Fonctionnalité
                  </th>
                  {TIERS.map((t) => (
                    <th
                      key={t.id}
                      className="p-3 font-bold text-primary-500 text-center min-w-[100px]"
                    >
                      <div className="text-lg">{t.emoji}</div>
                      <div className="text-xs">{t.name}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Convention de marquage (typographie laique uniquement) :
                  - "✓"        : disponible sans condition
                  - "-"        : non disponible
                  - "✓*"       : disponible en Starter mais payant >5 sieges
                                 (renvoie a la note bleue de bas de tableau)
                  - "✓**"      : disponible mais cout operateur additionnel
                                 (phishing/vishing/smishing, renvoie a la
                                 note ambre de bas de tableau)
                  - une chaine : niveau (Lite, Avancée…), peut aussi être
                                 suffixee par * ou ** */}
                <FeatureRow
                  label="Code source AGPL"
                  cells={["✓", "-", "-", "-"]}
                />
                <FeatureRow label="Self-host" cells={["✓", "-", "-", "✓"]} />
                <FeatureRow
                  label="Cloud SaaS hébergé France"
                  cells={["-", "✓", "✓", "✓"]}
                />
                <FeatureRow
                  label="Gratuit jusqu'à 5 utilisateurs"
                  cells={["✓", "✓", "-", "-"]}
                />
                <FeatureRow
                  label="5 modules de base"
                  cells={["✓", "✓", "✓", "✓"]}
                />
                <FeatureRow
                  label={`Catalogue complet (${LIBELLE_CATALOGUE})`}
                  cells={["-", "✓*", "✓", "✓"]}
                />
                <FeatureRow
                  label="Mascotte évolutive"
                  cells={["✓", "✓", "✓", "✓"]}
                />
                <FeatureRow
                  label="Console dirigeant"
                  cells={["Basique", "Standard", "Avancée", "Avancée"]}
                />
                <FeatureRow
                  label="Score de risque humain"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="SSO M365 / Google"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="SCIM v2 (Entra/Okta)"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Certificats individuels PDF"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="API REST publique"
                  cells={["-", "-", "Illimitée", "Illimitée"]}
                />
                <FeatureRow
                  label="Connecteur CISO Assistant"
                  cells={["✓", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Webhooks signés HMAC"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Phishing email - génération templates"
                  cells={["-", "-", "Illimité**", "Illimité**"]}
                />
                <FeatureRow
                  label="Vishing IA souverain 🇫🇷 (Mistral + Piper TTS)"
                  cells={["-", "-", "✓**", "✓**"]}
                />
                <FeatureRow
                  label="Smishing IA souverain 🇫🇷 (Mistral)"
                  cells={["-", "-", "✓**", "✓**"]}
                />
                <FeatureRow
                  label="Quishing IA souverain 🇫🇷 (QR codes piégés)"
                  cells={["-", "-", "✓**", "✓**"]}
                />
                <FeatureRow
                  label="MCP Server (agents IA Claude/Mistral/GPT)"
                  cells={["✓", "✓", "✓", "✓"]}
                />
                <FeatureRow
                  label="Challenges d'équipe"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Marketplace communauté"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="IA Coach personnalisé"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Cyber-Réflexe (incidents)"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Pack NIS2 turnkey"
                  cells={["Lite", "Lite", "Complet", "Complet"]}
                />
                <FeatureRow
                  label="Hub conformité multi-référentiels (NIS2, RGPD, ISO 27001…)"
                  cells={["-", "-", "✓", "✓"]}
                />
                <FeatureRow
                  label="Veille fuites de données salariés (RSSI · DPA)"
                  cells={["-", "-", "-", "✓"]}
                />
                <FeatureRow
                  label="Multi-établissements"
                  cells={["-", "-", "Light", "Filiales"]}
                />
                <FeatureRow
                  label="Customer Success Manager"
                  cells={["-", "-", "Dédié", "Dédié + onsite"]}
                />
                <FeatureRow
                  label="Disponibilité visée"
                  cells={["-", "-", "-", "99,9 %"]}
                />
                <FeatureRow
                  label="Option SecNumCloud"
                  cells={["-", "-", "-", "✓"]}
                />
                <FeatureRow
                  label="Marque blanche + portail revendeur multi-clients"
                  cells={["-", "-", "-", "✓"]}
                />
                <FeatureRow
                  label="Support"
                  cells={[
                    "Communauté",
                    "Email 48h*",
                    "Chat prioritaire",
                    "Prioritaire + DPO",
                  ]}
                />
              </tbody>
            </table>
          </div>

          {/* Notes de bas de tableau */}
          <div className="mt-4 space-y-3 text-sm">
            {/* Note * : feature dispo en Starter mais payante >5 sieges */}
            <div className="rounded-lg border border-primary-200 bg-primary-50 dark:border-primary-900/50 dark:bg-primary-900/15 p-4 text-primary-900 dark:text-primary-100">
              <p>
                <strong>*</strong> Disponible dans l'offre Starter, mais{" "}
                <strong>uniquement payant au-delà de 5 utilisateurs</strong>{" "}
                (forfait 19 €/mois 6-15 sièges). En-dessous de 5 sièges, c'est
                gratuit pour toujours mais ces fonctions précises ne sont pas
                activées - un signal pour faire grandir ton équipe avec nous.
              </p>
            </div>

            {/* Note ** : phishing/vishing/smishing modèle */}
            <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-900/15 p-4 text-amber-900 dark:text-amber-100">
              <p>
                <strong>** Phishing / Vishing / Smishing</strong> - Humanix
                génère gratuitement les{" "}
                <strong>templates et scripts pédagogiques</strong> via IA
                souveraine Mistral. L'<strong>envoi réel</strong> (emails, SMS,
                appels téléphoniques) n'est <strong>pas inclus</strong> : chaque
                message a un coût opérateur (provider transactionnel SMS, email,
                ou SIP). Deux options : (1) vous gérez l'envoi via votre propre
                provider FR, ou (2)
                <a
                  href="mailto:contact@humanix-cybersecurity.fr?subject=Forfait+phishing+vishing+smishing+sur+mesure"
                  className="underline font-medium ml-1"
                >
                  forfait sur mesure
                </a>{" "}
                avec exécution complète et traçabilité par Humanix.
              </p>
            </div>
          </div>
        </section>

        {/* =====================================================================
          ROI - chiffres a froid, sans urgence
          ===================================================================== */}
        <section className="mb-16">
          <div className="rounded-3xl border-2 border-emerald-200 dark:border-emerald-900/40 bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/40 p-6 sm:p-10 shadow-sm">
            <div className="grid sm:grid-cols-[auto_1fr] gap-6 items-start">
              <div className="text-6xl" aria-hidden="true">
                💡
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.25em] font-bold text-emerald-700 dark:text-emerald-300 mb-2">
                  Retour sur investissement · sans embellir
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-primary-500 dark:text-accent-300 mb-3 leading-tight">
                  Les chiffres, posés froidement.
                </h2>
                <ul className="space-y-2 text-gray-700">
                  <Roi
                    label="Les cyberattaques subies en un an par une entreprise française attaquée"
                    value="coûtent 15 000 € en médiane (rapport Hiscox 2023)"
                  />
                  <Roi
                    label="Notre offre Pro pour 25 collaborateurs"
                    value="coûte 750 €/an (63 €/mois en annuel) ou 900 €/an en mensuel"
                  />
                  <Roi
                    label="Taux de clic sur les simulations, mesuré par un éditeur chez ses propres clients"
                    value="33,1 % avant formation, 4,1 % après un an (KnowBe4 2025, sans groupe témoin ; un essai contrôlé indépendant de 2025 mesure un effet bien plus faible)"
                  />
                  <Roi
                    label="Prime d'assurance cyber"
                    value="aucun barème public : ce qu'une preuve de formation change se négocie avec ton courtier"
                  />
                </ul>
                <p className="text-sm text-gray-600 mt-4 italic">
                  À 900 €/an, l'investissement est rentabilisé dès la première
                  attaque évitée.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================================
          FAQ
          ===================================================================== */}
        <section className="mb-16">
          <div className="text-center mb-8">
            <h2 className="text-3xl font-extrabold text-primary-500 mb-2">
              Questions fréquentes
            </h2>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <Faq question="C'est trop pas cher, ça m'inspire pas confiance">
              Notre code est en open source sur GitHub, vous pouvez l'auditer
              ligne par ligne. Notre équipe vit de l'expertise et de
              l'accompagnement (audit, formation, RSSI externalisé), pas du
              hold-up sur les abonnements SaaS. Le prix bas est un choix
              politique : la cybersécurité ne doit pas être un luxe.
            </Faq>
            <Faq question="Pourquoi gratuit en self-host si vous êtes sérieux ?">
              C'est exactement le modèle de CISO Assistant (intuitem), OpenCTI
              (Filigran), Centreon, Wazuh. Open source = plateforme libre +
              service expert payant. Modèle éprouvé qui finance durablement le
              développement.
            </Faq>
            <Faq question="Comment tester avant de payer ?">
              Pas d&apos;essai gratuit sur les paliers payants : la{" "}
              <LienVersDemo
                demo={demo}
                className="underline"
                sansDemo="démo en ligne"
              >
                démo en ligne
              </LienVersDemo>{" "}
              (comptes pré-remplis, données fictives) couvre déjà ce besoin. Le
              plan{" "}
              <Link href="/inscription" className="underline">
                Starter
              </Link>{" "}
              est gratuit jusqu&apos;à 5 sièges (forever-free, sans CB), puis 19
              €/mois forfait jusqu&apos;à 15 sièges. Au-delà : Pro à 3
              €/utilisateur/mois (mensuel sans engagement ou annuel −17 %).
            </Faq>
            <Faq question="Mes données sont-elles hébergées en France ?">
              Hébergement en France (Scaleway, Paris) pour toute la plateforme,
              tous paliers confondus. Option SecNumCloud disponible en
              Enterprise.
            </Faq>
            <Faq question="Que se passe-t-il en cas de désinstallation ?">
              Tes données restent accessibles 30 jours pour export complet
              (RGPD). Au-delà, suppression définitive avec attestation. Les
              certificats individuels déjà émis restent valables.
            </Faq>
            <Faq question="Y aura-t-il des hausses de prix dans 6 mois ?">
              La grille de mai 2026 est garantie pour 12 mois minimum. Les
              clients déjà inscrits gardent leur tarif lock-in à vie
              (grand-fathering). Toute évolution sera annoncée 60 jours en
              avance.
            </Faq>
            <Faq question="Quel est l'engagement contractuel ?">
              Aucun engagement minimum sur Cloud. Tu peux résilier à tout moment
              depuis ta console, prorata jour exact. Engagement annuel = remise
              de 17 à 21 %, totalement optionnel.
            </Faq>
            <Faq question="Quelle différence avec votre concurrent intuitem (CISO Assistant) ?">
              Aucune, on est complémentaires. CISO Assistant fait la conformité
              (registres, contrôles, preuves). Humanix fait la sensibilisation
              humaine (modules, gamification, phishing). Notre intégration
              native exporte les preuves Humanix vers CISO Assistant.
            </Faq>
            <Faq question="Proposez-vous la marque blanche ou un programme revendeur ?">
              Oui, en Enterprise. Vous déployez la plateforme sous votre marque
              (logo, couleurs, sous-domaine, emails, certificats). Le programme
              revendeur permet en plus de créer et gérer des espaces clients,
              chacun sous sa propre marque, avec cascade automatique de la vôtre
              - pensé pour les ESN, MSSP et cabinets de conseil.
            </Faq>
          </div>
        </section>

        {/* =====================================================================
          CTA FINAL - invitation cosy, pas urgence
          ===================================================================== */}
        <section
          aria-labelledby="cta-final"
          className="relative text-center bg-gradient-to-br from-primary-500 via-primary-600 to-accent-500 rounded-3xl p-8 sm:p-12 text-white shadow-xl overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="absolute -top-12 -right-8 text-[180px] opacity-10 select-none pointer-events-none rotate-12"
          >
            🌱
          </div>
          <p className="text-xs uppercase tracking-[0.3em] font-bold opacity-80 mb-2 relative">
            A toi de jouer
          </p>
          <h2
            id="cta-final"
            className="font-display text-3xl sm:text-4xl font-extrabold mb-3 relative leading-tight"
          >
            Prends une étoile, prends un compte, ou juste un café.
          </h2>
          <p className="text-lg opacity-90 mb-8 max-w-xl mx-auto leading-relaxed relative">
            Self-host libre ou cloud gratuit en 2 minutes. Premier module
            jouable immédiatement. Pas de carte bancaire, pas de relance
            commerciale, pas de pression.
          </p>
          <div className="flex flex-wrap justify-center gap-3 relative">
            <Link
              href="/rejoindre"
              className="bg-white text-primary-500 font-bold px-6 sm:px-8 py-4 rounded-2xl hover:scale-105 transition shadow-lg"
            >
              🧭 Trouver mon profil
            </Link>
            <LienVersDemo
              demo={demo}
              className="bg-white/10 backdrop-blur border-2 border-white/70 text-white font-bold px-6 sm:px-8 py-4 rounded-2xl hover:bg-white/20 transition"
            >
              🎮 Tester la démo publique
            </LienVersDemo>
            <a
              href="https://github.com/Humanix-Cybersecurity/Humanix-Academie"
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white/10 backdrop-blur border-2 border-white/70 text-white font-bold px-6 sm:px-8 py-4 rounded-2xl hover:bg-white/20 transition"
            >
              ⭐ Voir le repo GitHub
              <span className="sr-only"> (nouvel onglet)</span>
            </a>
            <a
              href="mailto:contact@humanix-cybersecurity.fr"
              className="bg-white/10 backdrop-blur border-2 border-white/70 text-white font-bold px-6 sm:px-8 py-4 rounded-2xl hover:bg-white/20 transition"
            >
              📞 Échanger avec un expert
            </a>
          </div>
          <p className="text-xs opacity-70 mt-6 relative">
            Une question ? <strong>contact@humanix-cybersecurity.fr</strong> -
            on répond sous 4 h ouvrées.
          </p>
        </section>

        {/* =====================================================================
          CITATION FINALE - signature cosy "Hex veille"
          ===================================================================== */}
        <section className="text-center pt-10 pb-4">
          <blockquote className="font-display italic text-base sm:text-lg text-gray-600 dark:text-gray-300 max-w-2xl mx-auto leading-relaxed">
            « Le prix est un choix politique. On a choisi de ne laisser personne
            au bord du chemin - pas par charité, par stratégie. La cybersécurité
            ne peut pas être un luxe quand la majorité des violations de données
            impliquent un humain. »
          </blockquote>
          <p
            aria-hidden="true"
            className="mt-4 text-xs uppercase tracking-[0.25em] text-accent-500/70 font-bold"
          >
            - Hex veille
          </p>
        </section>
      </div>
    </main>
  );
}

// =============================================================================
// SOUS-COMPOSANTS
// =============================================================================

// Le rendu des cards (PricingCard + CtaButton) a migre dans
// components/PricingCarousel.tsx car il est devenu interactif.
// Ce fichier reste un Server Component pour la metadata SEO.

function Trust({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-full px-3 py-1 font-medium text-gray-700">
      {children}
    </span>
  );
}

// Palette 6 saisons cyclees (cyan/emerald/amber/purple/rose/indigo) pour
// donner du caractere aux 9 cartes "Pourquoi Humanix" - la grammaire
// visuelle est partagee avec /comparatif, /librairie, /manifeste.
const DIFF_PALETTES = [
  {
    bg: "from-cyan-50 via-white to-blue-50 dark:from-slate-900 dark:via-slate-900 dark:to-cyan-950/40",
    ring: "border-cyan-200 dark:border-cyan-900/40",
    accent: "text-cyan-700 dark:text-cyan-300",
  },
  {
    bg: "from-emerald-50 via-white to-teal-50 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/40",
    ring: "border-emerald-200 dark:border-emerald-900/40",
    accent: "text-emerald-700 dark:text-emerald-300",
  },
  {
    bg: "from-amber-50 via-white to-yellow-50 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/40",
    ring: "border-amber-200 dark:border-amber-900/40",
    accent: "text-amber-700 dark:text-amber-300",
  },
  {
    bg: "from-purple-50 via-white to-pink-50 dark:from-slate-900 dark:via-slate-900 dark:to-purple-950/40",
    ring: "border-purple-200 dark:border-purple-900/40",
    accent: "text-purple-700 dark:text-purple-300",
  },
  {
    bg: "from-rose-50 via-white to-amber-50 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/40",
    ring: "border-rose-200 dark:border-rose-900/40",
    accent: "text-rose-700 dark:text-rose-300",
  },
  {
    bg: "from-indigo-50 via-white to-cyan-50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40",
    ring: "border-indigo-200 dark:border-indigo-900/40",
    accent: "text-indigo-700 dark:text-indigo-300",
  },
];

function DiffCard({
  emoji,
  title,
  text,
  paletteIndex = 0,
}: {
  emoji: string;
  title: string;
  text: string;
  paletteIndex?: number;
}) {
  const palette = DIFF_PALETTES[paletteIndex % DIFF_PALETTES.length];
  return (
    <article
      className={`rounded-3xl border-2 ${palette.ring} bg-gradient-to-br ${palette.bg} p-6 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all animate-slide-up h-full`}
      style={{ animationDelay: `${paletteIndex * 60}ms` }}
    >
      <div className="text-3xl mb-3" aria-hidden="true">
        {emoji}
      </div>
      <h3
        className={`font-display text-lg font-extrabold ${palette.accent} mb-2 leading-tight`}
      >
        {title}
      </h3>
      <p className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
        {text}
      </p>
    </article>
  );
}

function FeatureRow({ label, cells }: { label: string; cells: string[] }) {
  return (
    <tr className="border-b border-gray-100 last:border-0 hover:bg-primary-50/30">
      <td className="p-3 text-gray-700 sticky left-0 bg-white z-10">{label}</td>
      {cells.map((c, i) => (
        <td key={i} className="p-3 text-center">
          <FeatureCell value={c} />
        </td>
      ))}
    </tr>
  );
}

/**
 * Rendu d'une case du tableau comparatif.
 *
 * Convention de marquage (typographie laique, sans symbole religieux) :
 *   ✓         : disponible sans condition  -> coche verte
 *   -         : non disponible              -> tiret gris
 *   ✓*        : dispo mais payant au-dela de 5 sieges (renvoie a la note
 *               bleue de bas de tableau, marqueur asterisque simple)
 *   ✓**       : dispo mais cout operateur additionnel pour l'envoi reel
 *               (renvoie a la note ambre, marqueur double asterisque)
 *   "Texte*"  : texte libre + asterisque simple (note bleue)
 *   "Texte**" : texte libre + double asterisque (note ambre)
 *   "Texte"   : texte libre normal (Lite, Avancée, etc.)
 *
 * On evite la dague (†) qui peut être lue comme une croix latine, ce qui
 * sort du registre purement typographique attendu sur une page commerciale.
 */
function FeatureCell({ value }: { value: string }) {
  // Detection : on regarde d'abord le double asterisque (plus spécifique).
  // L'ordre est critique : "Texte**".endsWith("*") === true aussi.
  const hasDoubleStar = value.endsWith("**");
  const hasSingleStar = !hasDoubleStar && value.endsWith("*");
  // Strip tous les asterisques de fin pour extraire le contenu pur.
  const core = value.replace(/\*+$/, "");

  if (core === "✓") {
    return (
      <span>
        <span className="text-success font-bold">✓</span>
        {hasSingleStar && (
          <sup className="ml-0.5 text-primary-500 font-bold">*</sup>
        )}
        {hasDoubleStar && (
          <sup className="ml-0.5 text-amber-600 font-bold">**</sup>
        )}
      </span>
    );
  }
  if (core === "-") {
    return <span className="text-gray-300">-</span>;
  }
  return (
    <span className="text-xs font-medium text-gray-700">
      {core}
      {hasSingleStar && (
        <sup className="ml-0.5 text-primary-500 font-bold">*</sup>
      )}
      {hasDoubleStar && (
        <sup className="ml-0.5 text-amber-600 font-bold">**</sup>
      )}
    </span>
  );
}

function Roi({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-baseline gap-3">
      <span className="text-success text-lg flex-shrink-0">→</span>
      <span>
        <span className="text-gray-700">{label} </span>
        <strong className="text-primary-500">{value}</strong>
      </span>
    </li>
  );
}

function Faq({
  question,
  children,
}: {
  question: string;
  children: ReactNode;
}) {
  return (
    <details className="card group">
      <summary className="font-bold text-primary-500 cursor-pointer list-none flex items-center justify-between">
        <span>{question}</span>
        <span className="text-accent-500 group-open:rotate-45 transition-transform text-xl">
          +
        </span>
      </summary>
      <p className="text-sm text-gray-600 mt-3 leading-relaxed">{children}</p>
    </details>
  );
}
