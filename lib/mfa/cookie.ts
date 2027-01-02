// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Pose du cookie `mfa_fresh` (cote serveur uniquement). Separe de step-up.ts
// pour garder ce dernier pur et testable sans next/headers. Appele chaque
// fois qu'un second facteur vient d'etre prouve en direct : verification d'un
// code TOTP au step-up, ou fin d'un enrolement (qui exige deja un code).
//
// Et leur effacement a la deconnexion (effacerPreuvesDeSession).
import { cookies } from "next/headers";
import { WEBAUTHN_FRESH_COOKIE } from "@/lib/webauthn";
import {
  signMfaFresh,
  mfaFreshCookieDomain,
  signerEnrolementConfirme,
  verifierEnrolementConfirme,
  MFA_FRESH_COOKIE,
  MFA_FRESH_TTL_MS,
  MFA_ENROL_COOKIE,
  MFA_ENROL_TTL_MS,
} from "@/lib/mfa/step-up";

export async function poserCookieMfaFresh(userId: string): Promise<void> {
  const domain = mfaFreshCookieDomain();
  const jar = await cookies();
  jar.set(MFA_FRESH_COOKIE, signMfaFresh(userId), {
    httpOnly: true,
    // Memes regles que les cookies de session (lib/auth.ts) : Secure des
    // qu'un domaine partage est pose (contexte .localhost inclus) ou en prod.
    secure: !!domain || process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(MFA_FRESH_TTL_MS / 1000),
    domain,
  });
}

// Marqueur d'un enrolement tout juste confirme (cf. lib/mfa/step-up.ts).
// Propre a l'hote : l'enrolement se fait d'un bout a l'autre sur la meme page.
export async function poserMarqueurEnrolement(userId: string): Promise<void> {
  const jar = await cookies();
  jar.set(MFA_ENROL_COOKIE, signerEnrolementConfirme(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(MFA_ENROL_TTL_MS / 1000),
  });
}

export async function enrolementVientDEtreConfirme(
  userId: string,
): Promise<boolean> {
  const jar = await cookies();
  return verifierEnrolementConfirme(jar.get(MFA_ENROL_COOKIE)?.value, userId);
}

export async function effacerMarqueurEnrolement(): Promise<void> {
  const jar = await cookies();
  jar.set(MFA_ENROL_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Efface les preuves posees dans ce navigateur. Appele a la deconnexion
 * (evenement signOut de lib/auth.ts) : une session close n'en laisse aucune
 * derriere elle, et la connexion suivante repart de zero.
 *
 * Un cookie ne s'efface qu'avec les attributs de sa pose : meme chemin et,
 * pour mfa_fresh, meme domaine partage. La preuve de presentation de cle
 * (wac_fresh, posee par /api/webauthn/login/verify) est propre a l'hote :
 * elle s'efface sur l'hote ou l'on se deconnecte.
 */
export async function effacerPreuvesDeSession(): Promise<void> {
  const domain = mfaFreshCookieDomain();
  const jar = await cookies();
  jar.set(MFA_FRESH_COOKIE, "", {
    httpOnly: true,
    secure: !!domain || process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    domain,
  });
  jar.set(WEBAUTHN_FRESH_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  jar.set(MFA_ENROL_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}
