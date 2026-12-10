// SPDX-License-Identifier: AGPL-3.0-or-later
// Sommes-nous sur l'instance de demonstration, d'apres sa configuration ?
//
// La demo est ouverte a tous et ses comptes sont partages, administrateur
// compris. Tout ce qui sort du serveur (un message, une connexion vers un
// serveur choisi par la personne connectee) doit donc s'y arreter. Ce module
// est la question que posent ces gardes ; il n'importe rien, pour pouvoir
// etre lu depuis n'importe quelle couche.
//
// Lu a chaque appel : la variable n'est pas connue a la construction de
// l'image. A ne pas confondre avec estInstanceDemo() de ./lien-demo.ts, qui
// regarde aussi le nom d'hote et ne sert qu'a choisir un lien.
export function estInstanceDeDemo(): boolean {
  return process.env.DEMO_MODE === "true";
}
