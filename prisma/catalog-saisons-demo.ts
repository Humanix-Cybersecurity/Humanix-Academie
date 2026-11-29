// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Catalogue DEMO Open Core - 2 saisons × 3 episodes = 6 modules genériques.
//
// Ce catalogue est livre dans le repo PUBLIC AGPLv3. Il sert de fallback
// quand le catalogue commercial complet (prisma/catalog-saisons.ts) n'est
// pas disponible - par exemple sur un fork OSS ou une install self-host
// qui n'a pas le contenu premium.
//
// LICENCE DU CONTENU DEMO : CC BY-SA 4.0
//   Reutilisable par les forks AGPL avec attribution. Les sources sont
//   des recommandations publiques (ANSSI, CERT-FR, NIST, Verizon DBIR).
//
// CONTRASTE AVEC LE CATALOGUE COMMERCIAL :
//   - Demo : 2 saisons (mots de passe, phishing reconnaitre) × 3 modules
//   - Pro/Cloud : 27 saisons × 6 modules = 159 modules officiels avec
//     scenarios crafted par experts, persona-specific, IA generatives,
//     simulation phishing, vishing, smishing, quishing, deepfakes...
//
// Cf. docs/OPEN_CORE.md pour l'architecture complete.

import type { CatalogSaison } from "./catalog-saisons-shared";

export const CATALOG_SAISONS_DEMO: CatalogSaison[] = [
  {
    slug: "mots-de-passe-bases",
    title: "Mots de passe : les bases",
    description:
      "Les 3 règles d'or pour protéger ses comptes : longueur, unicité, double authentification. Source : recommandations publiques ANSSI.",
    coverEmoji: "🔑",
    order: 1,
    audience: "tous",
    episodes: [
      {
        slug: "01-longueur",
        title: "La longueur compte",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "02-reutilisation",
        title: "Ne JAMAIS réutiliser",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "03-double-auth",
        title: "La double authentification",
        durationMinutes: 6,
        difficulty: "medium",
      },
    ],
  },
  {
    slug: "reconnaitre-phishing",
    title: "Reconnaître un phishing",
    description:
      "Les 3 réflexes essentiels face à un email suspect : vérifier le domaine, résister à l'urgence, signaler. Source : recommandations publiques CERT-FR.",
    coverEmoji: "🎣",
    order: 2,
    audience: "tous",
    episodes: [
      {
        slug: "01-domaine",
        title: "Vérifier le domaine",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "02-urgence",
        title: "Le levier d'urgence",
        durationMinutes: 5,
        difficulty: "medium",
      },
      {
        slug: "03-signaler",
        title: "Signaler un phishing",
        durationMinutes: 4,
        difficulty: "easy",
      },
    ],
  },
  {
    slug: "mobile-essentiels",
    title: "Mobile : les essentiels",
    description:
      "Les 3 réflexes mobiles qui évitent 80% des incidents : verrouillage automatique, Wi-Fi public, permissions d'apps. Source : recommandations publiques ANSSI et CNIL.",
    coverEmoji: "📱",
    order: 3,
    audience: "tous",
    episodes: [
      {
        slug: "01-verrouillage",
        title: "Le verrouillage en 30 secondes",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "02-wifi-public",
        title: "Le Wi-Fi du café qui s'appelle Free-Airport",
        durationMinutes: 6,
        difficulty: "medium",
      },
      {
        slug: "03-permissions",
        title: "La lampe-torche qui veut accéder aux contacts",
        durationMinutes: 5,
        difficulty: "easy",
      },
    ],
  },
  // -----------------------------------------------------------------------------
  // SAISON "MAITRISE DE L'IA" (mai 2026, post-launch sprint)
  // 12 episodes officiels. Le contenu pedagogique detaille (MDX scenario,
  // quiz, choix) est dans content/saisons-demo/maitrise-ia/.
  // Pour les episodes sans MDX, le moteur fallback (cf. components/Episode
  // Player.tsx) sert un contenu generique base sur le titre + description.
  // Sources : chaque module cite les siennes en fin de debrief (textes
  // officiels, CNIL, ANSSI, etudes publiees). Ne rien citer ici ni dans la
  // description qui n'ait ete lu a la source.
  // -----------------------------------------------------------------------------
  {
    slug: "maitrise-ia",
    title: "Maîtrise de l'IA générative",
    description:
      "12 épisodes pour utiliser ChatGPT, Claude et consorts sans déléguer ton esprit critique. Hallucinations, atrophie cognitive, shadow AI, deepfakes, AI Act. Sources : textes officiels (règlement européen sur l'IA, CNIL, ANSSI) et études publiées.",
    coverEmoji: "🧠",
    order: 4,
    audience: "tous",
    episodes: [
      {
        slug: "01-hallucinations",
        title: "Quand ChatGPT invente : la mécanique des hallucinations",
        durationMinutes: 6,
        difficulty: "easy",
      },
      {
        slug: "02-autorite-textuelle",
        title: "Le piège de l'autorité textuelle",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "03-atrophie-critique",
        title: "L'atrophie du muscle critique : que dit l'étude du MIT ?",
        durationMinutes: 7,
        difficulty: "medium",
      },
      {
        slug: "04-mes-donnees-partent-ou",
        title: "Mes données partent où ?",
        durationMinutes: 6,
        difficulty: "medium",
      },
      {
        slug: "05-shadow-ai",
        title: "Shadow AI : quand l'IT ne sait pas",
        durationMinutes: 6,
        difficulty: "medium",
      },
      {
        slug: "06-deepfakes-vocaux",
        title: "Deepfakes vocaux : 3 secondes d'audio suffisent",
        durationMinutes: 7,
        difficulty: "medium",
      },
      {
        slug: "07-biais-equite",
        title: "Biais & équité : quand un LLM exclut sans le voir",
        durationMinutes: 6,
        difficulty: "medium",
      },
      {
        slug: "08-prompt-injection",
        title: "Prompt injection : manipuler un assistant IA",
        durationMinutes: 7,
        difficulty: "hard",
      },
      {
        slug: "09-verifier-sources",
        title: "Vérifier les sources : la méthode des 3 sources",
        durationMinutes: 5,
        difficulty: "easy",
      },
      {
        slug: "10-co-pilote-pas-pilote",
        title: "Co-pilote, pas pilote : workflow avec l'humain final",
        durationMinutes: 6,
        difficulty: "medium",
      },
      {
        slug: "11-ai-act-2026",
        title: "AI Act 2026 : ce qui change pour ton équipe",
        durationMinutes: 8,
        difficulty: "hard",
      },
      {
        slug: "12-charte-ia",
        title: "Bâtir une charte IA pour ton entreprise",
        durationMinutes: 7,
        difficulty: "medium",
      },
    ],
  },
  {
    slug: "exposition-numerique",
    title: "Exposition numérique",
    description:
      "Comprendre et réduire son exposition : mots de passe fuités, fuites d'organisation, MFA, cloisonnement, droit à l'effacement. Déclenchée par le vérificateur d'exposition gratuit. Sources : cybermalveillance.gouv.fr, CNIL.",
    coverEmoji: "🔓",
    order: 3,
    audience: "tous",
    episodes: [
      {
        slug: "01-mot-de-passe-compromis",
        title: "Ton mot de passe a fuité",
        durationMinutes: 3,
        difficulty: "easy",
      },
      {
        slug: "02-email-dans-une-fuite",
        title: "Ton email est dans une fuite",
        durationMinutes: 3,
        difficulty: "easy",
      },
      {
        slug: "03-activer-la-mfa",
        title: "La MFA, ton filet de sécurité",
        durationMinutes: 4,
        difficulty: "medium",
      },
      {
        slug: "04-alias-et-cloisonnement",
        title: "Cloisonne tes emails",
        durationMinutes: 3,
        difficulty: "easy",
      },
      {
        slug: "05-opt-out-data-brokers",
        title: "Reprends la main sur tes données",
        durationMinutes: 5,
        difficulty: "medium",
      },
      {
        slug: "06-reflexes-apres-fuite",
        title: "Les 72 heures après une fuite",
        durationMinutes: 4,
        difficulty: "medium",
      },
      {
        slug: "07-reduire-son-empreinte",
        title: "Ton ombre numérique",
        durationMinutes: 5,
        difficulty: "medium",
      },
    ],
  },
];
