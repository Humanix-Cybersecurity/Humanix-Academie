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

import { createHmac, timingSafeEqual } from "node:crypto";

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
 * Nettoie la destination de retour apres le step-up : une adresse interne
 * seulement, jamais un lien externe (anti open-redirect), jamais le tunnel
 * /connexion lui-meme (sinon on y reste).
 */
export function nettoyerNext(next: string | null | undefined): string {
  if (!next) return "/post-login";
  if (!next.startsWith("/") || next.startsWith("//")) return "/post-login";
  if (next.startsWith("/connexion")) return "/post-login";
  return next;
}

// ---------------------------------------------------------------------------
// Cookie `mfa_fresh` : preuve signee qu'un second facteur a ete verifie.
// Meme schema HMAC que le cookie de fraicheur WebAuthn (lib/webauthn.ts) :
// payload base64url « { userId, expiresAt } » puis HMAC-SHA256 avec
// AUTH_SECRET. Inforgeable sans le secret, donc un client ne peut pas se
// declarer « a jour » tout seul.
// ---------------------------------------------------------------------------

type FreshEnvelope = { userId: string; expiresAt: number };

function getSecret(): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET non defini");
  return Buffer.from(s, "utf-8");
}

export function signMfaFresh(userId: string, now: number = Date.now()): string {
  const env: FreshEnvelope = { userId, expiresAt: now + MFA_FRESH_TTL_MS };
  const payload = Buffer.from(JSON.stringify(env), "utf-8").toString(
    "base64url",
  );
  const mac = createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyMfaFresh(
  token: string | undefined | null,
  expectedUserId: string,
  now: number = Date.now(),
): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expected = createHmac("sha256", getSecret()).update(parts[0]).digest();
  let received: Buffer;
  try {
    received = Buffer.from(parts[1], "base64url");
  } catch {
    return false;
  }
  if (
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  ) {
    return false;
  }
  let env: FreshEnvelope;
  try {
    env = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8"));
  } catch {
    return false;
  }
  if (typeof env.expiresAt !== "number" || env.expiresAt < now) return false;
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
