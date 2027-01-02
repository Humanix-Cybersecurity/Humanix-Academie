// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique /dpo - landing dediee aux Delegues a la Protection des
// Données (DPO).
//
// POURQUOI cette page existe :
//   - Le DPO est un persona cible spécifique : il combine cyber + juridique +
//     organisationnel. Aucune plateforme SAT/HRM en France ne lui parle
//     directement.
//   - La promesse Humanix pour le DPO : la plateforme elle-même est
//     RGPD-by-design (registre fourni, DPA modèle, 72h pre-rempli, hosting
//     Scaleway Paris, audit log RGPD complet). Le DPO peut auditer et
//     deleguer la sensibilisation cyber sans craindre que l'outil lui-même
//     soit un trou.
//   - Position commerciale : le DPO est souvent le declencheur d'achat dans
//     les PME qui anticipent NIS2 (directive pas encore transposee en France,
//     cf. docs/COMPLIANCE.md). Il faut lui donner un point d'entree qui parle son
//     langage.
//
// CONTENU :
//   - Hero cosy avec invitation a la lecture DPO
//   - 5 promesses tracables (registre, DPA, 72h, droits, audit log)
//   - Cas d'usage concret "DPO de PME 80 personnes"
//   - Liens vers /confidentialite, /sécurité, modules pedagogiques DPO
//   - Citation finale "Hex veille"
//
// ROADMAP (mise a jour 2026-05-24) :
//   - /admin/dpo : ✅ LIVRE - dashboard avec compteurs RGPD 90j, queue
//     effacement art. 17, activite 30j
//   - /admin/conformite-rgpd : ✅ LIVRE - parcours de mise en conformite en
//     10 etapes pour l'entreprise cliente (ex /admin/dpo/parcours)
//   - /admin/conformite-rgpd/aipd : ✅ LIVRE - generateur AIPD avec template
//     pre-rempli (ex /admin/dpo/aipd)
//   - /admin/dpo/retention : ✅ LIVRE - config retention par tenant
//   - Saison `dpo-quotidien` : ✅ LIVREE - 6 modules MDX (AIPD, CNIL,
//     transferts hors UE, profilage, base legale, mutualisation PME)
//   - /integrations/privacy-tools : ✅ LIVRE 2026-05-24 - connecteur
//     dedie Privacy Tools (OneTrust, Didomi, Privacy.fr) via endpoint
//     `/api/v1/dpo-export`
//   - Reference dans HeaderBar + footer (déjà fait)

import Link from "next/link";
import HexBackdrop from "@/components/HexBackdrop";
import { BreadcrumbJsonLd } from "@/lib/seo/jsonld";

const DPO_TITLE =
  "Espace DPO - Sensibilisation RGPD-by-design | Humanix Académie";
const DPO_DESC =
  "Pour les Délégués à la Protection des Données : Humanix Académie est RGPD-by-design. Registre des traitements fourni, DPA modèle pré-signé, procédure 72 h CNIL pré-remplie, hébergement Scaleway Paris, audit log complet. Sensibilisation cyber qu'un DPO peut auditer et déléguer.";

export const metadata = {
  title: DPO_TITLE,
  description: DPO_DESC,
  alternates: { canonical: "/dpo" },
  openGraph: {
    title: DPO_TITLE,
    description: DPO_DESC,
    type: "website",
    url: "/dpo",
    images: [
      { url: "/logo-humanix-academie-512.png", width: 512, height: 512 },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Espace DPO - Sensibilisation RGPD-by-design",
    description:
      "Registre des traitements, DPA modèle, procédure 72 h pré-remplie. Plateforme cyber qu'un DPO peut auditer.",
    images: ["/logo-humanix-academie-512.png"],
  },
};

const PROMESSES = [
  {
    emoji: "📋",
    title: "Registre des traitements fourni",
    palette: {
      bg: "from-cyan-50 via-white to-blue-50 dark:from-slate-900 dark:via-slate-900 dark:to-cyan-950/40",
      ring: "border-cyan-200 dark:border-cyan-900/40",
      accent: "text-cyan-700 dark:text-cyan-300",
    },
    body: "Humanix Académie est un sous-traitant au sens RGPD. Tu reçois dès le plan Découverte : le registre des traitements de la plateforme (article 30), avec finalités, données, durées, garanties - pré-rempli, signé, exportable. Plus besoin de le faire toi-même.",
  },
  {
    emoji: "📜",
    title: "DPA modèle en pièce jointe",
    palette: {
      bg: "from-emerald-50 via-white to-teal-50 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/40",
      ring: "border-emerald-200 dark:border-emerald-900/40",
      accent: "text-emerald-700 dark:text-emerald-300",
    },
    body: "Data Processing Agreement (article 28 RGPD) déjà rédigé selon les exigences CNIL et signables en 1 minute. Liste exhaustive des sous-traitants ultérieurs (Scaleway Paris pour l'hosting, Mistral Paris pour l'IA, Mollie pour le paiement). Aucune dépendance Cloud Act par défaut.",
  },
  {
    emoji: "⏰",
    title: "Procédure 72h pré-remplie",
    palette: {
      bg: "from-amber-50 via-white to-yellow-50 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/40",
      ring: "border-amber-200 dark:border-amber-900/40",
      accent: "text-amber-700 dark:text-amber-300",
    },
    body: "En cas de fuite côté Humanix : runbook 72h documenté, contact CNIL sur la liaison directe, formulaire pré-rempli. Côté tenant : module pédagogique 03-fuite-72h disponible pour former tes équipes à leur propre procédure.",
  },
  {
    emoji: "🔓",
    title: "Droits RGPD complets, traces",
    palette: {
      bg: "from-purple-50 via-white to-pink-50 dark:from-slate-900 dark:via-slate-900 dark:to-purple-950/40",
      ring: "border-purple-200 dark:border-purple-900/40",
      accent: "text-purple-700 dark:text-purple-300",
    },
    body: "Accès, rectification, effacement, portabilité (art. 15-22) implémentés nativement dans /profil pour chaque apprenant. Audit log RGPD centralisé (PR #88) trace toute action sur les données personnelles. Tu peux répondre à une demande de droit en 4 clics, avec preuve d'exécution.",
  },
  {
    emoji: "🇫🇷",
    title: "Hébergement souverain Scaleway Paris",
    palette: {
      bg: "from-rose-50 via-white to-amber-50 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/40",
      ring: "border-rose-200 dark:border-rose-900/40",
      accent: "text-rose-700 dark:text-rose-300",
    },
    body: "Données personnelles hébergées en France (Scaleway Paris). Sous-traitants UE : email transactionnel via Scaleway TEM (Paris), paiement via Mollie (Amsterdam - régulé DNB), IA générative via Mistral (Paris). Aucune donnée personnelle ne traverse le Cloud Act US. Option SecNumCloud disponible en Enterprise.",
  },
  {
    emoji: "🛡",
    title: "Audit complet, code lisible",
    palette: {
      bg: "from-indigo-50 via-white to-cyan-50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40",
      ring: "border-indigo-200 dark:border-indigo-900/40",
      accent: "text-indigo-700 dark:text-indigo-300",
    },
    body: "Plateforme open source AGPLv3. Tu peux auditer le code ligne par ligne, le forker, l'auto-héberger. Plus de boîte noire à justifier au COMEX. Le rapport d'audit de sécurité est public (Markdown versionné Git, PDF à la demande).",
  },
];

export default function DpoLandingPage() {
  return (
    <main id="main-content" className="overflow-x-hidden animate-fadeIn">
      <BreadcrumbJsonLd
        items={[
          { name: "Accueil", path: "/" },
          { name: "Espace DPO", path: "/dpo" },
        ]}
      />
      {/* ================================================================
          1. HERO - invitation au DPO
          ================================================================ */}
      <HexBackdrop intensity="soft" className="bg-humanix-soft">
        <section
          aria-labelledby="hero-title"
          className="max-w-5xl mx-auto px-4 pt-12 pb-10 sm:pt-16 sm:pb-12 text-center"
        >
          <p className="text-xs sm:text-sm uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
            Espace DPO · RGPD-by-design
          </p>
          <h1
            id="hero-title"
            className="font-display text-4xl sm:text-6xl font-extrabold text-primary-500 dark:text-accent-300 leading-[1.05] mb-4 animate-slide-up"
            style={{ animationDelay: "100ms" }}
          >
            Une plateforme qu'un{" "}
            <span className="text-accent-500">DPO peut auditer.</span>
          </h1>
          <p
            className="text-lg sm:text-xl text-gray-700 dark:text-gray-200 max-w-2xl mx-auto leading-relaxed animate-slide-up"
            style={{ animationDelay: "220ms" }}
          >
            Humanix Académie est un outil de sensibilisation cyber. Mais c'est
            aussi un sous-traitant RGPD. On a fait le choix d'être auditable par
            construction : registre fourni, DPA modèle, 72h pré-rempli, hosting
            Scaleway Paris, audit log complet, code AGPLv3 public.
          </p>
        </section>
      </HexBackdrop>

      <div className="max-w-5xl mx-auto px-4 py-10 space-y-10">
        {/* ============================================================
            2. PROMESSES - 6 cards palette saisons
            ============================================================ */}
        <section aria-labelledby="promesses-title" className="space-y-1">
          <div className="text-center mb-6">
            <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
              6 promesses traçables
            </p>
            <h2
              id="promesses-title"
              className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight"
            >
              Ce qu'un DPO trouve dans Humanix.
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 pt-4">
            {PROMESSES.map((p, idx) => (
              <article
                key={p.title}
                className={`rounded-3xl border-2 ${p.palette.ring} bg-gradient-to-br ${p.palette.bg} p-6 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all animate-slide-up h-full`}
                style={{ animationDelay: `${idx * 60}ms` }}
              >
                <div className="text-4xl mb-3" aria-hidden="true">
                  {p.emoji}
                </div>
                <h3
                  className={`font-display text-lg font-extrabold ${p.palette.accent} mb-2 leading-tight`}
                >
                  {p.title}
                </h3>
                <p className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                  {p.body}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* ============================================================
            3. CAS D'USAGE - DPO de PME 80 personnes
            ============================================================ */}
        <section
          aria-labelledby="usecase-title"
          className="rounded-3xl border-2 border-primary-200 dark:border-primary-900/40 bg-gradient-to-br from-blue-50 via-white to-indigo-50 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/40 p-6 sm:p-10 shadow-sm animate-slide-up"
          style={{ animationDelay: "120ms" }}
        >
          <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
            Cas d'usage typique
          </p>
          <h2
            id="usecase-title"
            className="font-display text-2xl sm:text-3xl font-extrabold text-primary-500 dark:text-accent-300 mb-4 leading-tight"
          >
            DPO de PME, 80 personnes, à l'approche de NIS2.
          </h2>
          <div className="space-y-4 text-base text-gray-700 dark:text-gray-200 leading-relaxed">
            <p>
              <strong className="text-primary-500 dark:text-accent-300">
                La situation :
              </strong>{" "}
              tu es DPO mutualisé (3 jours/semaine), tu pilotes la conformité de
              plusieurs PME françaises. NIS2 arrive en droit français, et leurs
              directions te demandent déjà de prouver que les collaborateurs
              sont sensibilisés à la cyber. Tu cherches une plateforme qui ne te
              rajoute pas elle-même une dette RGPD.
            </p>
            <p>
              <strong className="text-primary-500 dark:text-accent-300">
                Ce qu'apporte Humanix :
              </strong>{" "}
              tu déploies le tenant en 30 minutes. Le registre, le DPA, la
              procédure 72h sont fournis dans /admin. Tu n'as plus qu'à les
              annexer à ton dossier de sous-traitants. La plateforme propose
              elle-même les modules pédagogiques pour former tes collaborateurs
              sur les sujets RGPD opérationnels (règle des 3 questions, droit
              d'accès, registre, sous-traitants - saison{" "}
              <Link
                href="/apprendre"
                className="text-accent-500 underline font-medium"
              >
                donnees-sensibles
              </Link>{" "}
              complète 6/6).
            </p>
            <p>
              <strong className="text-primary-500 dark:text-accent-300">
                Le bonus :
              </strong>{" "}
              tu peux donner accès a la console{" "}
              <Link
                href="/admin"
                className="text-accent-500 underline font-medium"
              >
                /admin
              </Link>{" "}
              au dirigeant, qui voit en temps réel le taux de complétion. Plus
              besoin d'envoyer un PDF mensuel - la preuve est consultable et
              exportable. La météo cyber{" "}
              <Link
                href="/cyber-meteo"
                className="text-accent-500 underline font-medium"
              >
                /cyber-meteo
              </Link>{" "}
              donne le contexte national CERT-FR. Tu économises 4 à 6 heures par
              mois.
            </p>
          </div>
        </section>

        {/* ============================================================
            4. ESPACE DPO OPERATIONNEL - ce qui est livre + ce qui arrive
            ============================================================ */}
        <section
          aria-labelledby="dpo-space-title"
          className="rounded-3xl border-2 border-emerald-200 dark:border-emerald-900/40 bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/40 p-6 sm:p-10 shadow-sm animate-slide-up"
          style={{ animationDelay: "200ms" }}
        >
          <p className="text-xs uppercase tracking-[0.25em] font-bold text-emerald-700 dark:text-emerald-300 mb-2">
            Espace DPO opérationnel · disponible maintenant
          </p>
          <h2
            id="dpo-space-title"
            className="font-display text-2xl sm:text-3xl font-extrabold text-primary-500 dark:text-accent-300 mb-4 leading-tight"
          >
            Ton espace dédié, déjà en production.
          </h2>
          <p className="text-base text-gray-700 dark:text-gray-200 mb-5 leading-relaxed">
            Cinq outils opérationnels te sont déjà accessibles dans la console
            (rôle ADMIN/RSSI/SUPERADMIN). Pas de promesse "Q4 2026", c'est en
            ligne aujourd'hui.
          </p>
          <ul className="space-y-3 text-base text-gray-700 dark:text-gray-200 leading-relaxed">
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white px-2 py-1 rounded mt-0.5"
              >
                Live
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Dashboard{" "}
                  <Link
                    href="/admin/dpo"
                    className="underline hover:text-accent-500"
                  >
                    /admin/dpo
                  </Link>{" "}
                  :
                </strong>{" "}
                ce que la plateforme conserve de tes utilisateurs : compteurs
                RGPD 90 jours, queue des demandes d'effacement art. 17 avec flag{" "}
                <em>en retard</em>, activité RGPD 30 jours.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white px-2 py-1 rounded mt-0.5"
              >
                Live
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Mise en conformité{" "}
                  <Link
                    href="/admin/conformite-rgpd"
                    className="underline hover:text-accent-500"
                  >
                    /admin/conformite-rgpd
                  </Link>{" "}
                  :
                </strong>{" "}
                dix étapes pour mettre <em>ton</em> entreprise en règle —
                registre, mentions, sous-traitants, durées, droits des
                personnes. Une action concrète par étape, des modèles à
                télécharger, aucun jargon. Rien à voir avec ce que Humanix fait
                de tes données : c&apos;est ta paie, tes caméras, ton fichier
                clients.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white px-2 py-1 rounded mt-0.5"
              >
                Live
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Générateur AIPD{" "}
                  <Link
                    href="/admin/conformite-rgpd/aipd"
                    className="underline hover:text-accent-500"
                  >
                    /admin/conformite-rgpd/aipd
                  </Link>{" "}
                  :
                </strong>{" "}
                template d'analyse d'impact pré-rempli pour les nouveaux
                traitements de la PME. Export PDF prêt pour la CNIL.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white px-2 py-1 rounded mt-0.5"
              >
                Live
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Saison{" "}
                  <Link
                    href="/apprendre/saison/dpo-quotidien"
                    className="underline hover:text-accent-500"
                  >
                    Quotidien d'un DPO
                  </Link>{" "}
                  (6 modules MDX) :
                </strong>{" "}
                AIPD, contrôle CNIL, transferts hors UE, profilage / décision
                automatisée, base légale, mutualisation entre PME. Tu te formes
                toi-même et tu formes ton entourage.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white px-2 py-1 rounded mt-0.5"
              >
                Live
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Politique de rétention{" "}
                  <Link
                    href="/admin/dpo/retention"
                    className="underline hover:text-accent-500"
                  >
                    /admin/dpo/retention
                  </Link>{" "}
                  :
                </strong>{" "}
                configure le seuil de conservation par tenant (RGPD art. 5.1.e),
                purge automatique au-delà du seuil, compteur tenant 90 jours.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="shrink-0 text-xs font-bold uppercase tracking-wider bg-blue-500 text-white px-2 py-1 rounded mt-0.5"
              >
                New
              </span>
              <span>
                <strong className="text-primary-500 dark:text-accent-300">
                  Connecteur{" "}
                  <Link
                    href="/integrations/privacy-tools"
                    className="underline hover:text-accent-500"
                  >
                    Privacy Tools
                  </Link>{" "}
                  :
                </strong>{" "}
                push direct vers OneTrust, Didomi, Privacy.fr - preuves de
                sensibilisation et compteurs RGPD via API JSON
                <code className="font-mono text-xs bg-gray-100 dark:bg-slate-800 px-1.5 py-0.5 rounded mx-1">
                  /api/v1/dpo-export
                </code>
                .
              </span>
            </li>
          </ul>

          <div className="mt-6 rounded-2xl border border-gray-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 p-4">
            <p className="text-xs uppercase tracking-wider font-bold text-gray-500 dark:text-gray-400 mb-2">
              À venir (suite de la roadmap 2026-2027)
            </p>
            <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-200">
              <li className="flex items-start gap-2">
                <span aria-hidden="true">📨</span>
                <span>
                  <strong>Wizard notification CNIL 72 h</strong> : génération
                  guidée du dossier de violation (formulaire + courrier
                  pré-rempli).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span aria-hidden="true">📞</span>
                <span>
                  <strong>Connecteur centres d'appel</strong> (Aircall,
                  RingCentral) pour rattacher automatiquement les demandes RGPD
                  reçues par téléphone à la queue DPO.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span aria-hidden="true">🌍</span>
                <span>
                  <strong>Registre des sous-traitants enrichi</strong> : suivi
                  des transferts hors UE par traitement, mécanismes de garantie
                  (CCT, BCR, code de conduite), avec alertes sur désuétude (cas
                  Schrems II / III).
                </span>
              </li>
            </ul>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-300 mt-5 italic">
            Tu es DPO pilote ? Tes retours orientent la prochaine vague.
            Écris-nous à{" "}
            <a
              href="mailto:rgpd@humanix-cybersecurity.fr"
              className="underline hover:text-accent-500"
            >
              rgpd@humanix-cybersecurity.fr
            </a>
            .
          </p>
        </section>

        {/* ============================================================
            5. CTA FINAL
            ============================================================ */}
        <section
          aria-labelledby="cta-title"
          className="relative rounded-3xl bg-gradient-to-br from-primary-500 via-primary-600 to-accent-500 text-white text-center p-8 sm:p-12 shadow-xl overflow-hidden animate-slide-up"
          style={{ animationDelay: "100ms" }}
        >
          <div
            aria-hidden="true"
            className="absolute -top-12 -right-8 text-[180px] opacity-10 select-none pointer-events-none rotate-12"
          >
            🛡
          </div>
          <p className="text-xs uppercase tracking-[0.3em] font-bold opacity-80 mb-2 relative">
            Échangeons
          </p>
          <h2
            id="cta-title"
            className="font-display text-3xl sm:text-4xl font-extrabold mb-3 relative leading-tight"
          >
            Tu es DPO ? On t'écoute.
          </h2>
          <p className="opacity-90 mb-6 max-w-xl mx-auto text-base sm:text-lg leading-relaxed relative">
            Que tu exerces en interne dans une PME, en mutualisation sur
            plusieurs structures, ou à ton compte - ta voix oriente la roadmap
            espace DPO. Démo dédiée 30 min, sans pression commerciale.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center relative">
            <a
              href="mailto:contact@humanix-cybersecurity.fr?subject=Espace+DPO+%E2%80%94+pilote+Humanix"
              className="bg-white text-primary-500 font-bold px-6 py-3 rounded-2xl hover:scale-105 transition shadow-lg"
            >
              📧 Demander une démo DPO
            </a>
            <Link
              href="/confidentialite"
              className="bg-white/10 backdrop-blur border border-white/40 text-white font-bold px-6 py-3 rounded-2xl hover:bg-white/20 transition"
            >
              Lire la politique de confidentialite
            </Link>
            <Link
              href="/securite"
              className="bg-white/10 backdrop-blur border border-white/40 text-white font-bold px-6 py-3 rounded-2xl hover:bg-white/20 transition"
            >
              Voir le Trust Center
            </Link>
          </div>
        </section>

        {/* ============================================================
            6. CITATION FINALE - signature cosy "Hex veille"
            ============================================================ */}
        <section className="text-center pt-8 pb-4">
          <blockquote className="font-display italic text-base sm:text-lg text-gray-600 dark:text-gray-300 max-w-2xl mx-auto leading-relaxed">
            « Un DPO ne devrait pas avoir a choisir entre un outil cyber utile
            et un outil cyber conforme. On a passe deux ans a construire
            l'option qui est les deux a la fois - et qu'on peut auditer. »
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
