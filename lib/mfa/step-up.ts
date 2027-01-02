// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Second facteur exige apres la connexion (step-up).
//
// LE TROU QUE CA FERME. Le code TOTP n'etait verifie que dans la voie
// « mot de passe » (lib/auth.ts, provider password). Une personne qui avait
// active la double authentification restait joignable par simple lien recu
// par e-mail ou par SSO : aucun second facteur n'etait demande sur ces
// voies. Et « Forcer la 2FA » (User.mfaForced) ne posait qu'un drapeau que
// rien ne lisait au moment de la connexion.
//
// LE PRINCIPE. Une session porte un marqueur `mfaPending` pose a la
// connexion (callback jwt de lib/auth.ts). Tant qu'il est vrai et qu'aucun
// cookie `mfa_fresh` valide n'est present, le layout racine renvoie vers
// /connexion/2fa, qui verifie un code TOTP (ou un code de secours), ou fait
// configurer la 2FA quand elle est imposee sans l'etre encore. La page de
// step-up pose alors le cookie signe. Les voies qui prouvent deja un facteur
// (mot de passe avec TOTP, cle d'acces) n'ont pas de marqueur et ne sont pas
// redirigees.
//
// Fonctions pures et deterministes, testees sans reseau ni base.

import { lirePourUsage, signerPourUsage } from "@/lib/signature-par-usage";

export const MFA_FRESH_COOKIE = "mfa_fresh";
// Aligne sur session.maxAge (12 h) : une session JWT ne vit pas plus
// longtemps, le cookie n'a pas a survivre au-dela.
export const MFA_FRESH_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Faut-il exiger un second facteur apres cette connexion ?
 *
 * - `password` : la voie mot de passe verifie deja le code TOTP dans son
 *   `authorize()` quand la 2FA est active. Il ne reste que le cas « 2FA
 *   imposee mais pas encore configuree » : la personne est entree sans
 *   second facteur, elle doit l'installer.
 * - `webauthn` : une cle d'acces est elle-meme un facteur fort, resistant
 *   au hameconnage. Rien de plus a demander.
 * - `demo` : comptes fictifs d'une demonstration, aucun second facteur.
 * - lien magique (`nodemailer`), SSO (`google`, `microsoft-entra-id`,
 *   `apple`), `dev-bypass` : aucun second facteur verifie. Si la personne a
 *   active la 2FA ou si elle lui est imposee, elle doit la prouver.
 */
export function needsMfaStepUp(input: {
  provider: string | null | undefined;
  mfaEnabled: boolean;
  mfaForced: boolean;
}): boolean {
  const provider = input.provider ?? "";
  if (provider === "demo") return false;
  if (provider === "webauthn") return false;
  if (provider === "password") {
    return input.mfaForced && !input.mfaEnabled;
  }
  return input.mfaEnabled || input.mfaForced;
}

/**
 * Chemins atteignables pendant l'attente du second facteur : la page de
 * step-up elle-meme, tout le tunnel /connexion (mot de passe oublie, reset,
 * verification), et la page d'erreur d'authentification. Tout le reste est
 * ferme tant que le facteur n'est pas prouve, y compris /profil : la 2FA se
 * configure sur /connexion/2fa, jamais ailleurs, pour qu'une session a demi
 * authentifiee ne puisse rien faire d'autre.
 */
export function cheminExemptDeStepUp(pathname: string): boolean {
  return pathname.startsWith("/connexion") || pathname.startsWith("/auth");
}

/**
 * Decision du garde du layout racine. Vrai = renvoyer vers /connexion/2fa.
 * Un chemin vide (en-tete absent) ne declenche jamais de redirection, pour
 * ne pas risquer une boucle sur une requete sans contexte.
 */
export function doitExigerStepUp(input: {
  mfaPending: boolean;
  cookieValide: boolean;
  pathname: string;
}): boolean {
  if (!input.mfaPending) return false;
  if (input.cookieValide) return false;
  if (!input.pathname) return false;
  if (cheminExemptDeStepUp(input.pathname)) return false;
  return true;
}

/**
 * Ou renvoyer une session en attente qui demande une page, ou null quand il
 * ne faut pas renvoyer :
 *  - une action serveur : elle repond elle-meme qu'il n'y a pas de session ;
 *  - une route d'API : elle repond 401 ;
 *  - le tunnel de connexion : on y est deja, pas de boucle ;
 *  - un chemin inconnu (en-tete absent) : pas de renvoi a l'aveugle.
 *
 * Meme adresse que le garde du layout racine. Celui-ci ne tourne pas lors
 * d'une navigation interne (Next ne rejoue pas un layout partage) : c'est la
 * lecture de la session qui renvoie alors, cf. lib/auth.ts.
 */
export function renvoiVersLeSecondFacteur(input: {
  pathname: string;
  action: boolean;
}): string | null {
  if (input.action) return null;
  const { pathname } = input;
  if (!pathname.startsWith("/")) return null;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  if (cheminExemptDeStepUp(pathname)) return null;
  return `/connexion/2fa?next=${encodeURIComponent(pathname)}`;
}

/**
 * Nettoie la destination de retour apres le step-up : une adresse interne
 * seulement, jamais un lien externe (anti open-redirect), jamais le tunnel
 * /connexion lui-meme (sinon on y reste).
 *
 * La destination est lue comme le navigateur la lira (analyse d'adresse de
 * la norme URL), et non a son seul debut : une fois resolue, elle doit etre
 * une adresse de ce site. Elle est rendue sous sa forme normalisee, chemin
 * et parametres, sans fragment. Cette forme est relue a son tour et doit se
 * relire a l'identique : ce qui part vers le navigateur est ce qui a ete
 * verifie.
 */
export function nettoyerNext(next: string | null | undefined): string {
  const repli = "/post-login";
  // Site fictif : seule compte la comparaison une fois l'adresse resolue.
  const site = "https://site.invalid";
  const lire = (valeur: string | null | undefined): string | null => {
    if (!valeur || !valeur.startsWith("/")) return null;
    try {
      const url = new URL(valeur, site);
      return url.origin === site ? `${url.pathname}${url.search}` : null;
    } catch {
      return null;
    }
  };
  const destination = lire(next);
  if (!destination || lire(destination) !== destination) return repli;
  if (destination.startsWith("/connexion")) return repli;
  return destination;
}

// ---------------------------------------------------------------------------
// Cookie `mfa_fresh` : preuve signee qu'un second facteur a ete verifie.
// Charge base64url « { userId, expiresAt } » signee HMAC-SHA256 avec une cle
// propre a cet usage, derivee de AUTH_SECRET (lib/signature-par-usage.ts).
// Inforgeable sans le secret, donc un client ne peut pas se declarer « a
// jour » tout seul. Et propre a son usage : la preuve d'une cle de securite
// ou un defi WebAuthn ne peuvent pas en tenir lieu, ni elle tenir lieu des
// leurs.
// ---------------------------------------------------------------------------

type FreshEnvelope = { userId: string; expiresAt: number };

export function signMfaFresh(userId: string, now: number = Date.now()): string {
  return signerPourUsage<FreshEnvelope>("second-facteur", {
    userId,
    expiresAt: now + MFA_FRESH_TTL_MS,
  });
}

export function verifyMfaFresh(
  token: string | undefined | null,
  expectedUserId: string,
  now: number = Date.now(),
): boolean {
  const env = lirePourUsage<FreshEnvelope>("second-facteur", token, now);
  if (!env) return false;
  return env.userId === expectedUserId;
}

// ---------------------------------------------------------------------------
// Cookie `mfa_enrol` : marqueur signe d'un enrolement tout juste confirme.
//
// Quand le second facteur est impose, la personne le configure sur
// /connexion/2fa, confirme par un code, lit ses codes de secours, puis
// continue. La preuve mfa_fresh n'est posee qu'a ce dernier pas, pour que les
// codes de secours restent a l'ecran (cf. app/connexion/2fa/actions.ts). Ce
// marqueur relie les deux pas : il n'existe que si un code vient d'etre
// verifie pour ce compte, dans ce navigateur, il y a moins d'un quart d'heure.
// Sans lui, rien n'ouvre l'acces sans code.
// ---------------------------------------------------------------------------

export const MFA_ENROL_COOKIE = "mfa_enrol";
export const MFA_ENROL_TTL_MS = 15 * 60 * 1000;

export function signerEnrolementConfirme(
  userId: string,
  now: number = Date.now(),
): string {
  return signerPourUsage<FreshEnvelope>("second-facteur-enrolement", {
    userId,
    expiresAt: now + MFA_ENROL_TTL_MS,
  });
}

export function verifierEnrolementConfirme(
  token: string | undefined | null,
  expectedUserId: string,
  now: number = Date.now(),
): boolean {
  const env = lirePourUsage<FreshEnvelope>(
    "second-facteur-enrolement",
    token,
    now,
  );
  if (!env) return false;
  return env.userId === expectedUserId;
}

/**
 * Domaine du cookie `mfa_fresh`, aligne sur celui des cookies de session
 * (lib/auth.ts getCookieDomain) : partage entre les sous-domaines de tenant
 * en production, host-only en dev (localhost / IP). Ainsi un step-up fait
 * sur l'espace d'un tenant vaut pour ses autres sous-domaines.
 */
export function mfaFreshCookieDomain(): string | undefined {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) return undefined;
  try {
    const hostname = new URL(url).hostname;
    if (
      hostname === "localhost" ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname) ||
      hostname.includes(":")
    ) {
      return undefined;
    }
    return `.${hostname.replace(/^www\./, "")}`;
  } catch {
    return undefined;
  }
}
