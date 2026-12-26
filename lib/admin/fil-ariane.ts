// SPDX-License-Identifier: AGPL-3.0-or-later
// =============================================================================
// Le fil d'Ariane de la console, calculé à partir de l'adresse courante.
//
// Deux règles :
//   1. un maillon correspond toujours à une page. Un dossier de app/admin
//      sans page (analytics, users, voir) ne donne aucun maillon : il n'y a
//      nulle part où aller ;
//   2. une page n'a qu'un nom. Celles du menu portent celui du menu
//      (lib/admin/menu.ts), les autres celui de PAGES_HORS_MENU, ci-dessous.
//
// Le navigateur ne peut pas lire app/admin. C'est le test voisin,
// lib/admin/fil-ariane.test.ts, qui compare ces deux listes aux pages
// réellement présentes : une page ajoutée sans nom, ou un nom resté après le
// retrait de sa page, le fait échouer.
// =============================================================================

import { SECTIONS, SUPERADMIN_SECTIONS } from "@/lib/admin/menu";

export type Maillon = { label: string; href: string };

/** La console elle-même : premier maillon de tous les fils. */
const CONSOLE: Maillon = { label: "Console", href: "/admin" };

/**
 * Les pages de la console absentes du menu, et le nom que le fil leur donne :
 * celui que la page se donne elle-même, en plus court.
 *
 * Les CLÉS sont des routes, écrites comme les dossiers de app/admin : jamais
 * d'accent, et un segment entre crochets là où l'adresse porte un
 * identifiant. Seuls les noms, à droite, sont du texte.
 */
export const PAGES_HORS_MENU: Record<string, string> = {
  "/admin/anecdotes/[id]": "Édition",
  "/admin/anecdotes/new": "Nouvelle anecdote",
  "/admin/billing": "Facturation",
  "/admin/conformite-rgpd/aipd": "Générateur AIPD",
  "/admin/conformite-rgpd/note-information": "Note d'information",
  "/admin/contributions/[id]": "Module",
  "/admin/contributions/new": "Nouveau module",
  "/admin/dpo/retention": "Rétention des données",
  "/admin/exercice-crise/[id]": "Cockpit hôte",
  "/admin/incidents/[id]": "Incident",
  "/admin/incidents/new": "Déclarer un incident",
  "/admin/moderation/[id]": "Modérer le module",
  "/admin/nis2/evaluer": "Auto-évaluation",
  "/admin/phishing/[campaignId]": "Campagne",
  "/admin/phishing/generer": "Générer",
  "/admin/phishing/lists": "Listes de destinataires",
  "/admin/phishing/personalize": "Personnaliser",
  "/admin/phishing/redteam": "Red team IA",
  "/admin/phishing/templates": "Templates email",
  "/admin/phishing/vulnerable-users": "Vulnérabilités",
  "/admin/revendeur/[clientId]": "Client",
  "/admin/smtp": "Configuration SMTP",
  "/admin/voir/[sessionId]": "Vue en tant que",
};

/** Le nom de chaque page, par route : le menu, puis les pages hors menu. */
const NOMS = new Map<string, string>([
  ...[...SECTIONS, ...SUPERADMIN_SECTIONS].flatMap((section) =>
    section.items.map((page): [string, string] => [page.href, page.label]),
  ),
  ...Object.entries(PAGES_HORS_MENU),
]);

/** Les routes à identifiant, découpées une fois pour toutes. */
const ROUTES_A_IDENTIFIANT = [...NOMS.keys()]
  .filter((route) => route.includes("["))
  .map((route) => route.split("/").filter(Boolean));

/** Le nom de la page servie à cette adresse, s'il y en a une. */
function nomDeLaPage(segments: string[]): string | undefined {
  // Comme le routeur : une route exacte passe avant une route à identifiant,
  // /admin/incidents/new avant /admin/incidents/[id].
  const exacte = NOMS.get(`/${segments.join("/")}`);
  if (exacte !== undefined) return exacte;
  const route = ROUTES_A_IDENTIFIANT.find(
    (r) =>
      r.length === segments.length &&
      r.every((s, i) => s.startsWith("[") || s === segments[i]),
  );
  return route && NOMS.get(`/${route.join("/")}`);
}

/** Les maillons du fil pour une adresse, du premier au dernier. */
export function filDeLaConsole(pathname: string): Maillon[] {
  const segments = pathname.split("/").filter(Boolean);
  const fil: Maillon[] = [];
  segments.forEach((segment, i) => {
    const parcourus = segments.slice(0, i + 1);
    const href = `/${parcourus.join("/")}`;
    const nom = href === CONSOLE.href ? CONSOLE.label : nomDeLaPage(parcourus);
    if (nom !== undefined) {
      fil.push({ label: nom, href });
    } else if (i === segments.length - 1) {
      // Une adresse qu'aucune page ne sert : le fil la montre telle quelle,
      // abrégée si elle est longue, plutôt que de s'arrêter avant elle.
      const brut = segment.length > 20 ? `${segment.slice(0, 8)}…` : segment;
      fil.push({ label: brut, href });
    }
  });
  // À l'accueil, le fil nomme aussi la page : « Console / Tableau de bord ».
  const accueil = NOMS.get(CONSOLE.href);
  if (pathname === CONSOLE.href && accueil !== undefined) {
    fil.push({ label: accueil, href: CONSOLE.href });
  }
  return fil;
}
