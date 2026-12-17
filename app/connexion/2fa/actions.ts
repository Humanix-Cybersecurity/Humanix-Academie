// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Server action du step-up : verifie le second facteur (code TOTP ou code de
// secours) d'une session « en attente », puis pose le cookie mfa_fresh qui
// ouvre l'acces. Le marqueur mfaPending du jeton reste vrai : c'est le cookie
// qui fait foi (cf. le garde du layout racine, lib/mfa/step-up.ts).
"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { verifyTotpCode } from "@/lib/totp";
import { consumeBackupCode } from "@/lib/password";
import { checkRateLimit } from "@/lib/rate-limit";
import { auditLog, AuditActions, AuditOutcomes } from "@/lib/audit";
import { poserCookieMfaFresh } from "@/lib/mfa/cookie";

// Un code TOTP ne vaut qu'un million de valeurs : sans frein, il est
// enumerable. On borne a 10 essais par 15 minutes et par compte, en plus de
// la fenetre serree du TOTP (pas 30 s).
const MAX_ESSAIS = 10;
const FENETRE_MS = 15 * 60 * 1000;

export async function verifierCodeStepUp(formData: FormData): Promise<{
  ok: boolean;
  error?: string;
}> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: "Session expiree. Reconnecte-toi." };
  }
  const userId = session.user.id;

  const rl = checkRateLimit(`mfa-stepup:${userId}`, MAX_ESSAIS, FENETRE_MS);
  if (!rl.ok) {
    return {
      ok: false,
      error: "Trop d'essais. Patiente quelques minutes puis reessaie.",
    };
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!code) {
    return { ok: false, error: "Saisis le code a 6 chiffres." };
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      role: true,
      tenantId: true,
      mfaEnabled: true,
      mfaSecret: true,
      mfaBackupCodesHash: true,
    },
  });
  if (!user?.mfaEnabled || !user.mfaSecret) {
    // Rien a verifier : la session ne devrait pas etre ici. On refuse plutot
    // que de poser le cookie.
    return { ok: false, error: "Aucune double authentification a verifier." };
  }

  let valide = verifyTotpCode(user.mfaSecret, code);
  if (!valide && user.mfaBackupCodesHash) {
    const consumed = consumeBackupCode(code, user.mfaBackupCodesHash);
    if (consumed) {
      await db.user.update({
        where: { id: userId },
        data: { mfaBackupCodesHash: consumed.newHashedJson },
      });
      valide = true;
    }
  }

  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "";

  if (!valide) {
    await auditLog({
      action: AuditActions.USER_LOGIN_FAILED,
      outcome: AuditOutcomes.FAILURE,
      actor: { userId, email: user.email, role: user.role },
      tenantId: user.tenantId,
      target: { type: "user", id: userId, label: user.email },
      ip,
      message: "Second facteur invalide au step-up",
    });
    return { ok: false, error: "Code invalide. Reessaie." };
  }

  await poserCookieMfaFresh(userId);
  await auditLog({
    action: AuditActions.USER_LOGIN_SUCCESS,
    outcome: AuditOutcomes.SUCCESS,
    actor: { userId, email: user.email, role: user.role },
    tenantId: user.tenantId,
    target: { type: "user", id: userId, label: user.email },
    ip,
    message: "Second facteur valide au step-up",
  });
  return { ok: true };
}

// Appelee quand une personne a configure sa 2FA imposee sur cette page et a
// vu ses codes de secours : on pose alors le cookie mfa_fresh. On ne le fait
// pas des confirmMfaEnrollment, sinon le rafraichissement de route qui suit
// l'action re-executerait la page, qui redirigerait avant l'affichage des
// codes. On exige que la 2FA soit bien active pour ce compte.
export async function ouvrirApresEnrolement(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: "Session expiree. Reconnecte-toi." };
  }
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { mfaEnabled: true },
  });
  if (!user?.mfaEnabled) {
    return { ok: false, error: "La double authentification n'est pas active." };
  }
  await poserCookieMfaFresh(session.user.id);
  return { ok: true };
}
