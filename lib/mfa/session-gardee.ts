// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une session « en attente » de second facteur n'ouvre rien.
//
// Apres une connexion sans mot de passe (lien de connexion, SSO), une session
// existe avant que le second facteur soit prouve : elle porte le marqueur
// mfaPending, fige a la connexion (cf. lib/mfa/step-up.ts). Tant que la
// preuve, le cookie signe mfa_fresh, n'est pas la, cette session ne doit
// servir a rien : ni page, ni route d'API, ni action serveur.
//
// Le layout racine ne garde que les pages. La regle se tient donc ici, a la
// lecture de la session : `auth()` de lib/auth.ts est fabrique par
// garderSession et rend null pour une session en attente. Tout le code qui
// demande « qui est la ? » obtient la bonne reponse sans avoir a y penser.
//
// Fonction pure, testee sans reseau ni base : la lecture de la session et
// celle du cookie lui sont passees.

import { verifyMfaFresh } from "@/lib/mfa/step-up";

/** Ce que la garde lit d'une session. */
export type SessionAGarder = {
  user?: { id?: string | null; mfaPending?: boolean } | null;
};

/**
 * Vrai si la session peut servir : rien a prouver, ou second facteur prouve
 * pour ce compte. Faux pour une session absente.
 */
export function sessionOuverte(
  session: SessionAGarder | null | undefined,
  preuve: string | null | undefined,
  maintenant: number = Date.now(),
): boolean {
  if (!session?.user) return false;
  if (session.user.mfaPending !== true) return true;
  const userId = session.user.id;
  if (!userId) return false;
  return verifyMfaFresh(preuve, userId, maintenant);
}

/**
 * Fabrique le lecteur de session du produit a partir du lecteur brut.
 * La preuve n'est lue que si la session est en attente.
 *
 * `surSessionFermee` est appele quand une session en attente n'a pas sa
 * preuve, juste avant de rendre null. lib/auth.ts s'en sert pour renvoyer
 * vers l'ecran du second facteur quand c'est une page qui est demandee : il
 * peut donc lever (redirection de Next), et rien n'est alors rendu.
 */
export function garderSession<S extends SessionAGarder>(
  lireSession: () => Promise<S | null>,
  lirePreuve: () => Promise<string | null | undefined>,
  surSessionFermee?: () => Promise<void>,
): () => Promise<S | null> {
  return async () => {
    const session = await lireSession();
    if (!session) return null;
    if (session.user?.mfaPending !== true) return session;
    if (sessionOuverte(session, await lirePreuve())) return session;
    await surSessionFermee?.();
    return null;
  };
}
