// SPDX-License-Identifier: AGPL-3.0-or-later
// L'entree guidee de la demo apprenant : on commence par une situation
// concrete, pas par un tableau de bord.
//
// Le compte de demo est partage et sa progression s'accumule jusqu'a la
// remise a zero du dimanche : arriver sur « 20 modules sur 28 » et une lecon
// ne dit rien de ce que le produit fait. L'episode ci-dessous s'ouvre sur un
// email et trois decisions ; le catalogue, les badges et la boutique restent
// a un clic, apres le debrief ou par « Explorer librement ».
//
// L'episode vient des saisons de demo (content/saisons-demo), livrees avec le
// depot public : il existe sur toute instance, catalogue commercial ou non.
// lib/demo-mode/parcours-guide.test.ts verifie qu'il est bien la.

export const SITUATION_APPRENANT = {
  saison: "reconnaitre-phishing",
  episode: "01-domaine",
} as const;

/** La situation par laquelle la demo apprenant commence. */
export function cheminSituationApprenant(): string {
  return `/apprendre/${SITUATION_APPRENANT.saison}/${SITUATION_APPRENANT.episode}`;
}

/** L'exploration libre : le parcours complet, comme avant. */
export const CHEMIN_EXPLORATION_APPRENANT = "/apprendre";

// L'entree guidee de la demo direction : un exercice d'equipe, son resultat,
// un exemple de rapport (app/demo/direction). Les chemins sont ici, sans
// autre import, parce que app/demo/page.tsx est un composant client.
export const CHEMIN_DIRECTION = "/demo/direction";
export const CHEMIN_CONSOLE = "/admin";
export const CHEMIN_CHOIX_ROLE = "/demo";
