// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ou aller apres une connexion.
//
// La bibliotheque d'authentification ne rend, apres une connexion, qu'une
// adresse de l'origine de l'instance (AUTH_URL) : un chemin qu'on lui confie
// revient pose sur cette origine, et toute adresse d'une autre origine, le
// sous-domaine d'un espace compris, revient reduite a l'origine seule, sans
// chemin. Cette regle n'est pas elargie : lib/auth.ts ne definit pas de
// callback « redirect ».
//
// Deux consequences, tenues par ce module :
//   - l'adresse de retour confiee a une connexion est un CHEMIN, /post-login,
//     la page qui renvoie chaque compte vers le sous-domaine de son espace ;
//   - la page de connexion ne suit pas telle quelle l'adresse rendue, ce qui
//     ferait quitter le sous-domaine ou la personne vient de se connecter :
//     elle n'en garde que le chemin, suivi sur l'hote courant.
//
// Module sans import : il est charge par la page de connexion (navigateur)
// comme par l'envoi du lien de connexion (serveur).

/** La page qui oriente un compte apres sa connexion. */
export const CHEMIN_APRES_CONNEXION = "/post-login";

// Sert de base pour lire une adresse relative ; n'apparait jamais en sortie.
const BASE_DE_LECTURE = "https://instance.invalid";

// Un chemin a suivre : une barre, puis autre chose qu'une barre. Un navigateur
// lit « // » comme le debut d'un autre hote, et la lecture d'une adresse http
// ou https a deja change ses barres inverses en barres.
const CHEMIN_A_SUIVRE = /^\/[^/]/;

/**
 * Le chemin d'une adresse rendue par la connexion, a suivre sur l'hote
 * courant. L'origine de l'adresse est toujours ecartee : quoi qu'on lui
 * donne, cette fonction rend un chemin de l'hote courant.
 *
 * Rend /post-login quand l'adresse n'a pas de chemin a suivre : adresse
 * illisible, autre schema que http ou https, origine seule, chemin qui
 * designerait un autre hote.
 */
export function cheminSurCetHote(adresse: string): string {
  let url: URL;
  try {
    url = new URL(adresse, BASE_DE_LECTURE);
  } catch {
    return CHEMIN_APRES_CONNEXION;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return CHEMIN_APRES_CONNEXION;
  }
  if (!CHEMIN_A_SUIVRE.test(url.pathname)) return CHEMIN_APRES_CONNEXION;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * La reponse d'une connexion, son adresse reduite a un chemin de l'hote
 * courant. Une reponse sans adresse (echec, reponse absente) est rendue
 * telle quelle.
 */
export function surCetHote<R extends { url: string | null } | undefined>(
  reponse: R,
): R {
  if (!reponse || typeof reponse.url !== "string") return reponse;
  return { ...reponse, url: cheminSurCetHote(reponse.url) };
}
