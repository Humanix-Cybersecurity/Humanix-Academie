// SPDX-License-Identifier: AGPL-3.0-or-later
//
// POST /api/admin/smtp/test
//
// Teste la connexion SMTP du tenant courant (handshake + auth, pas
// d'envoi reel). Le resultat est aussi sauve dans TenantSmtpConfig
// (isVerified, lastVerifiedAt, lastError) pour affichage dans la UI.

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { auditLog, AuditActions } from "@/lib/audit";
import { estInstanceDeDemo } from "@/lib/demo-mode/instance";
import { testTenantSmtp } from "@/lib/smtp/sender";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const role = session.user.role as string;
  if (role !== "ADMIN" && role !== "RSSI" && role !== "SUPERADMIN") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const tenantId = await getCurrentTenantId();
  if (!tenantId) {
    return NextResponse.json({ error: "no_tenant" }, { status: 400 });
  }

  // Instance de demo : aucune connexion sortante vers un serveur choisi par
  // la personne connectee (le compte administrateur y est partage).
  if (estInstanceDeDemo()) {
    return NextResponse.json({ error: "demo_mode" }, { status: 403 });
  }

  const result = await testTenantSmtp(tenantId);

  await auditLog({
    action: AuditActions.TENANT_SMTP_TESTED,
    outcome: result.ok ? "SUCCESS" : "FAILURE",
    actor: {
      userId: session.user!.id as string,
      email: (session.user!.email as string) ?? "",
      role,
    },
    tenantId,
    metadata: result.ok
      ? { latencyMs: result.latencyMs }
      : { reason: result.reason, details: result.details },
  });

  return NextResponse.json(result);
}
