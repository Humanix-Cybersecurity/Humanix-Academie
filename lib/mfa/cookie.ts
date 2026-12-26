// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Pose du cookie `mfa_fresh` (cote serveur uniquement). Separe de step-up.ts
// pour garder ce dernier pur et testable sans next/headers. Appele chaque
// fois qu'un second facteur vient d'etre prouve en direct : verification d'un
// code TOTP au step-up, ou fin d'un enrolement (qui exige deja un code).
import { cookies } from "next/headers";
import {
  signMfaFresh,
  mfaFreshCookieDomain,
  MFA_FRESH_COOKIE,
  MFA_FRESH_TTL_MS,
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
