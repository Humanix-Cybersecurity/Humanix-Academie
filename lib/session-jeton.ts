// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un jeton de session sans identifiant de compte n'est pas une session.
//
// Le rappel `jwt` de lib/auth.ts relit le compte à chaque requête. Quand le
// compte est suspendu ou supprimé, il retire du jeton tout ce qui le
// désignait : il ne reste alors rien à porter. Renvoyer `null` dit à Auth.js
// qu'il n'y a pas de session, partout où elle se lit (pages, routes,
// actions, /api/auth/session), et lui fait retirer le cookie dès qu'une
// réponse peut le faire.

export function jetonDeSession<T extends { uid?: unknown }>(
  jeton: T,
): T | null {
  return typeof jeton.uid === "string" && jeton.uid !== "" ? jeton : null;
}
