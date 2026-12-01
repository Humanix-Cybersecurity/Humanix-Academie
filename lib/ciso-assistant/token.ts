// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que le connecteur CISO Assistant dit et fait de son jeton d'acces
// personnel : le message d'une connexion sans jeton, et le masque qui retire
// le jeton de tout texte destine a sortir.
//
// CE FICHIER N'IMPORTE RIEN, et doit rester ainsi. Il est lu par le client de
// l'API (client.ts, qui tire undici et node:dns) mais aussi par le formulaire
// de la console, qui est un composant client : ce qu'il importerait partirait
// dans le paquet envoye au navigateur.

/** Ce que disent la console, la synchronisation et le mode temps reel d'une
 * connexion enregistree sans jeton (avant ce changement : un compte et un
 * mot de passe). Rien n'est alors tente. */
export const TOKEN_REQUIRED_MESSAGE =
  "Connexion à reconfigurer : jeton d'accès personnel requis.";

/** Ce qui remplace le jeton partout ou il pourrait etre recopie. */
export const TOKEN_MASK = "[jeton masqué]";

/**
 * Retire le jeton d'un texte destine a sortir du client : message d'erreur,
 * ligne du journal de synchronisation (que la console diffuse), journal
 * d'audit, console du serveur.
 *
 * Une instance, ou un mandataire devant elle, peut recopier l'en-tete
 * Authorization dans un corps d'erreur ou dans l'adresse d'une redirection,
 * et undici cite la valeur d'un en-tete qu'il refuse. A appliquer AVANT toute
 * troncature : un jeton coupe en deux ne serait plus reconnu.
 */
export function maskToken(
  text: string,
  token: string | null | undefined,
): string {
  if (!token) return text;
  let masked = text.split(token).join(TOKEN_MASK);
  const encoded = encodeURIComponent(token);
  if (encoded !== token) masked = masked.split(encoded).join(TOKEN_MASK);
  return masked;
}
