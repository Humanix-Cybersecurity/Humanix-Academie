// SPDX-License-Identifier: AGPL-3.0-or-later
//
// /connexion/2fa - step-up du second facteur.
//
// Une session « en attente » (connexion par lien magique ou SSO alors que la
// 2FA est active, ou 2FA imposee pas encore configuree) atterrit ici, envoyee
// par le garde du layout racine. On verifie un code TOTP (ou un code de
// secours), ou on fait configurer la 2FA quand elle est imposee. Au succes, le
// cookie mfa_fresh est pose et la personne repart vers sa destination.
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { sessionAvantSecondFacteur } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  verifyMfaFresh,
  nettoyerNext,
  MFA_FRESH_COOKIE,
} from "@/lib/mfa/step-up";
import StepUpClient from "./StepUpClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Confirmer la connexion - Humanix Académie",
  description: "Dernière étape : prouve ton second facteur.",
  robots: { index: false, follow: false },
};

export default async function StepUpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Session brute : cette page existe pour les sessions en attente.
  const session = await sessionAvantSecondFacteur();
  if (!session?.user?.id) redirect("/connexion");

  const sp = await searchParams;
  const brut = Array.isArray(sp.next) ? sp.next[0] : sp.next;
  const next = nettoyerNext(brut ?? null);

  // Plus rien a prouver, ou deja prouve ce cycle : on ressort.
  if (!session.user.mfaPending) redirect(next);
  const jar = await cookies();
  if (verifyMfaFresh(jar.get(MFA_FRESH_COOKIE)?.value, session.user.id)) {
    redirect(next);
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      email: true,
      mfaEnabled: true,
      mfaForced: true,
      mfaBackupCodesHash: true,
    },
  });
  if (!user) redirect("/connexion");

  const backupRestants = user.mfaBackupCodesHash
    ? (() => {
        try {
          const a = JSON.parse(user.mfaBackupCodesHash as string);
          return Array.isArray(a) ? a.length : 0;
        } catch {
          return 0;
        }
      })()
    : 0;

  return (
    <StepUpClient
      email={user.email}
      mfaEnabled={user.mfaEnabled}
      backupCodesRestants={backupRestants}
      next={next}
    />
  );
}
