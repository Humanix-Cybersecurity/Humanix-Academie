// SPDX-License-Identifier: AGPL-3.0-or-later
// =============================================================================
// Le menu de la console : ses sections, ses pages et le nom de chacune.
//
// Deux lecteurs :
//   - la barre latérale (components/AdminSidebar.tsx), qui l'affiche ;
//   - le fil d'Ariane (lib/admin/fil-ariane.ts), qui y prend le nom des pages.
//
// Une page du menu n'a ainsi qu'un nom, écrit ici. Ce fichier ne contient que
// des données : il se lit aussi bien côté serveur que dans le navigateur.
// =============================================================================

import type { Role } from "@prisma/client";

export type NavItem = {
  href: string;
  label: string;
  icon: string; // emoji simple (compat tous navigateurs, pas de lib)
  gate?: "Pro+" | "Enterprise";
  /**
   * Role minimum requis pour voir cet item. Defaut = MANAGER (premier
   * niveau d'admin). Pour les operations qui modifient la configuration
   * du tenant (campagnes phishing, automations, modules), passer a ADMIN.
   * Pour les vues conformite/securite/RH, passer a RSSI.
   *
   * Si l'utilisateur connecte a un rang < minRole, l'item est masque.
   * Si la section devient vide apres filtrage, elle n'est pas rendue.
   *
   * Ajoute le 22/05/2026 apres signalement Florian : un MANAGER voyait
   * "Automations" dans la sidebar alors que la page n'est pas accessible
   * pour lui (bug visuel + redirect/error a l'arrivee).
   */
  minRole?: Role;
};

export type Section = {
  id: string; // slug stable (pour la persistance des etats open/close)
  title: string;
  icon: string;
  items: NavItem[];
};

// =============================================================================
// SECTIONS DE NAVIGATION
//
// Refonte mai 2026 (Sprint 1 simplicite) :
// On passe de 28 liens visibles a 12 (4 sections × 3 essentiels) + une
// section "Avance" repliee par defaut qui contient le reste.
//
// Principe : un DG/RSSI non-tech a besoin d'une douzaine de liens evidents,
// pas de 28. Les fonctions avancees (heatmap, forecast, licences Ed25519,
// etablissements...) restent accessibles via la section Avance, mais ne
// pesent pas sur la charge cognitive du quotidien.
// =============================================================================

// Convention pour les minRole :
// - MANAGER : lecture/vue, pilotage d'equipe (default si non specifie)
// - RSSI : conformite, securite, analytics sensibles, DPO
// - ADMIN : configuration du tenant (campagnes, automations, modules, SSO)
//
// Cf. lib/role-hierarchy.ts pour la justification. Les pages elles-memes
// font deja leurs propres checks server-side (defense en profondeur), la
// sidebar est juste cosmetique pour ne pas afficher de liens morts ou
// pages buggees pour le role courant.
export const SECTIONS: Section[] = [
  {
    id: "pilotage",
    title: "Pilotage",
    icon: "📊",
    items: [
      { href: "/admin", label: "Tableau de bord", icon: "📊" },
      { href: "/admin/utilisateurs", label: "Utilisateurs", icon: "👥" },
      // Automations = workflows tenant (envois auto, regles de scoring,
      // triggers). Page ADMIN-only, bug en MANAGER (signale Florian
      // 2026-05-22).
      {
        href: "/admin/automations",
        label: "Automations",
        icon: "⚙️",
        minRole: "ADMIN",
      },
    ],
  },
  {
    id: "sensibilisation",
    title: "Apprendre",
    icon: "🎓",
    items: [
      // Modules = configuration des saisons/episodes du tenant.
      {
        href: "/admin/modules",
        label: "Modules",
        icon: "📚",
        minRole: "ADMIN",
      },
      // Maturite IA = dashboard KPIs IA (lecture etendue).
      {
        href: "/admin/maturite-ia",
        label: "Maturité IA",
        icon: "🧠",
        minRole: "RSSI",
      },
      // Phishing/Vishing/Smishing/Quishing = declenchement de campagnes.
      {
        href: "/admin/phishing",
        label: "Phishing",
        icon: "🎣",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/challenge",
        label: "Challenges",
        icon: "🏆",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      // Exercice de crise en direct = drill cyber collectif (polling live).
      {
        href: "/admin/exercice-crise",
        label: "Exercice de crise",
        icon: "🚨",
        gate: "Pro+",
        minRole: "ADMIN",
      },
    ],
  },
  {
    id: "conformité",
    title: "Conformité",
    icon: "🛡",
    items: [
      // Posture NIS2/ReCyF vivante (score qui evolue avec la formation + les exercices).
      {
        href: "/admin/nis2",
        label: "Ma posture NIS2",
        icon: "🎯",
        gate: "Pro+",
        minRole: "RSSI",
      },
      {
        href: "/admin/conformite",
        label: "Référentiels",
        icon: "🛡",
        gate: "Pro+",
        minRole: "RSSI",
      },
      {
        href: "/admin/conformite-nis2",
        label: "NIS2",
        icon: "📋",
        gate: "Pro+",
        minRole: "RSSI",
      },
      // Deux entrees, deux sujets. Elles ont ete une seule ligne « Espace DPO »
      // jusqu'au 2026-08-19 : un nom de ROLE, sous lequel se sont agreges deux
      // sujets sans rapport. On nomme desormais par sujet, ce qui rend le
      // melange impossible a refaire.
      {
        // La conformite de SON entreprise. A sa place au milieu des autres
        // referentiels, pas sous ce que Humanix fait de ses donnees.
        href: "/admin/conformite-rgpd",
        label: "Conformité RGPD",
        icon: "🧭",
        minRole: "RSSI",
      },
      {
        // Les cinq regles adoptees par l'organe qui decide : l'acte, l'affiche,
        // les attestations de lecture. Pivot du parcours Mairies.
        href: "/admin/regles",
        label: "Règles de l'organisation",
        icon: "📜",
        minRole: "RSSI",
      },
      {
        // Ce que HUMANIX detient. URL conservee : champ d'API publique.
        href: "/admin/dpo",
        label: "Vos données chez Humanix",
        icon: "🛡",
        minRole: "RSSI",
      },
      {
        href: "/admin/exposition",
        label: "Veille exposition",
        icon: "🛡️",
        gate: "Enterprise",
        minRole: "RSSI",
      },
      {
        href: "/admin/audit",
        label: "Journal d'audit",
        icon: "📜",
        minRole: "RSSI",
      },
    ],
  },
  {
    id: "integrations",
    title: "Intégrations",
    icon: "🔗",
    items: [
      {
        href: "/admin/integrations",
        label: "Webhooks",
        icon: "🔗",
        minRole: "ADMIN",
      },
      {
        href: "/admin/integrations/ciso-assistant",
        label: "CISO Assistant",
        icon: "🛡",
        minRole: "ADMIN",
      },
      {
        href: "/admin/sso-saml",
        label: "SSO SAML",
        icon: "🔐",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/api-keys",
        label: "API Keys",
        icon: "🔑",
        gate: "Pro+",
        minRole: "ADMIN",
      },
    ],
  },
  {
    // Section "Avance" : tous les items secondaires regroupes ici. Repliee
    // par defaut dans l'UI (l'accordion ne s'ouvre que sur clic explicite).
    // Contient les fonctionnalites pointues (analytics avancees, simulations
    // multi-canaux, licences cryptographiques, multi-etablissements).
    id: "avance",
    title: "Avancé",
    icon: "🧰",
    items: [
      // Premiers pas = wizard onboarding pour ADMIN qui configure le tenant.
      {
        href: "/admin/onboarding",
        label: "Premiers pas",
        icon: "🚀",
        minRole: "ADMIN",
      },
      // Impact = analytics business etendus, plutot pour RSSI/dirigeant.
      {
        href: "/admin/impact",
        label: "Impact mesuré",
        icon: "📈",
        minRole: "RSSI",
      },
      {
        href: "/admin/business",
        label: "Impact business",
        icon: "💼",
        minRole: "RSSI",
      },
      {
        href: "/admin/analytics/heatmap",
        label: "Heatmap métier",
        icon: "🔥",
        minRole: "RSSI",
      },
      {
        href: "/admin/analytics/forecast",
        label: "Forecast & trajectoires",
        icon: "🔮",
        minRole: "RSSI",
      },
      // Liste sensible (users a risque). RSSI minimum (donnees nominatives
      // de fragilite cyber).
      {
        href: "/admin/users/at-risk",
        label: "Collaborateurs à accompagner",
        icon: "⚠️",
        minRole: "RSSI",
      },
      // Groupes = organisation d'equipe, accessible MANAGER.
      { href: "/admin/groupes", label: "Groupes", icon: "🏷️" },
      {
        href: "/admin/vishing",
        label: "Vishing 🇫🇷",
        icon: "📞",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/smishing",
        label: "Smishing 🇫🇷",
        icon: "📱",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/quishing",
        label: "Quishing 🇫🇷",
        icon: "🔳",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/contributions",
        label: "Contributions",
        icon: "✍️",
        minRole: "ADMIN",
      },
      {
        href: "/admin/incidents",
        label: "Cyber-Réflexe",
        icon: "🚨",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/etablissements",
        label: "Établissements",
        icon: "🏢",
        gate: "Pro+",
        minRole: "ADMIN",
      },
      {
        href: "/admin/marque-blanche",
        label: "Marque blanche",
        icon: "🎨",
        gate: "Enterprise",
        minRole: "ADMIN",
      },
      {
        href: "/admin/revendeur",
        label: "Revendeur",
        icon: "🏷️",
        gate: "Enterprise",
        minRole: "ADMIN",
      },
      // Licence Ed25519 = config crypto sensible.
      {
        href: "/admin/license",
        label: "Licence Ed25519",
        icon: "🔐",
        minRole: "ADMIN",
      },
    ],
  },
];

export const SUPERADMIN_SECTIONS: Section[] = [
  {
    id: "moderation",
    title: "Modération",
    icon: "⚖️",
    items: [
      { href: "/admin/moderation", label: "Marketplace", icon: "⚖️" },
      { href: "/admin/anecdotes", label: "Anecdotes", icon: "📅" },
    ],
  },
];
