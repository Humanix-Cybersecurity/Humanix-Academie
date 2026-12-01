"use server";
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Server actions de l'admin console CISO Assistant.
//
// Toutes les actions :
//   - Verifient le role (ADMIN / RSSI / SUPERADMIN) via requireAdmin()
//   - Logent dans AuditLog (CISO_CONNECTION_CONFIGURED, CISO_CONNECTION_TESTED,
//     CISO_CONNECTION_DELETED, CISO_SYNC_STARTED)
//   - Sont strictement scoped au tenant de l'admin (pas de cross-tenant)
//
// La sync elle-meme tourne en fire-and-forget : runSync() ne fait que
// creer le run et retourne le runId. L'execution reelle (lectures et
// upserts) tourne en arriere-plan et ecrit dans run.logs. L'UI streame
// les logs via SSE -> /api/admin/ciso-sync/[runId]/stream.
//
// La connexion se fait par un jeton d'acces personnel CISO Assistant, range
// chiffre. Il n'est jamais rendu au navigateur, ni ecrit au journal d'audit.
// Aucun compte ni mot de passe n'est plus lu.
//
// Un refus de saisie est RENDU ({ ok: false, message }), pas leve : en
// production, Next remplace le message d'une erreur levee par une action
// serveur par un texte generique, et la personne ne saurait pas quoi corriger.

import { revalidatePath } from "next/cache";
import { AuditAction, AuditOutcome, AuditSeverity } from "@prisma/client";
import { auth } from "@/lib/auth";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { db } from "@/lib/db";
import { auditLog } from "@/lib/audit";
import {
  encryptCisoToken,
  readCisoToken,
} from "@/lib/ciso-assistant/encryption";
import { testCisoConnection } from "@/lib/ciso-assistant/client";
import { runCisoSync } from "@/lib/ciso-assistant/sync";
import { SUPPORTED_FRAMEWORKS, type FrameworkRef } from "@/lib/mapping-grc";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) throw new Error("unauthorized");
  const role = session.user.role;
  if (role !== "ADMIN" && role !== "RSSI" && role !== "SUPERADMIN") {
    throw new Error("forbidden");
  }
  return {
    tenantId: await getCurrentTenantId(),
    actor: {
      userId: session.user.id as string,
      email: session.user.email as string,
      role: role as string,
    },
  };
}

export async function saveConnection(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { tenantId, actor } = await requireAdmin();
  const baseUrl = String(formData.get("baseUrl") ?? "").trim();
  // Les blancs autour d'un collage sont retires ; rien d'autre n'est touche.
  const token = String(formData.get("token") ?? "").trim();
  const folderName =
    String(formData.get("folderName") ?? "").trim() || "Humanix Académie";
  const ownerEmail = String(formData.get("ownerEmail") ?? "").trim() || null;
  const verifySSL = formData.get("verifySSL") === "on";
  const createAppliedControls = formData.get("createAppliedControls") === "on";
  const createFindings = formData.get("createFindings") === "on";
  const createRiskScenarios = formData.get("createRiskScenarios") === "on";
  const syncOwnerAsActor = formData.get("syncOwnerAsActor") === "on";
  const createIncidents = formData.get("createIncidents") === "on";
  const pushMetrologySamples = formData.get("pushMetrologySamples") === "on";
  const syncGroupsAsTeams = formData.get("syncGroupsAsTeams") === "on";
  const enableLiveMode = formData.get("enableLiveMode") === "on";
  const createWorkforceAsset = formData.get("createWorkforceAsset") === "on";
  const syncThreats = formData.get("syncThreats") === "on";
  const createDashboard = formData.get("createDashboard") === "on";

  const refus = (message: string) => ({ ok: false as const, message });

  if (!baseUrl) {
    return refus("L'URL de base est obligatoire.");
  }
  if (!/^https?:\/\//.test(baseUrl)) {
    return refus("L'URL de base doit commencer par http:// ou https://.");
  }
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    return refus("L'adresse du responsable est invalide.");
  }
  // Le jeton part tel quel dans un en-tete HTTP : ni blanc, ni retour a la
  // ligne, ni caractere hors ASCII. Le message ne recopie pas la saisie.
  if (token && !/^[\x21-\x7e]+$/.test(token)) {
    return refus(
      "Ce jeton contient un blanc, un retour à la ligne ou un caractère " +
        "accentué : collez-le tel que CISO Assistant l'a affiché.",
    );
  }

  const existing = await db.cisoAssistantConnection.findUnique({
    where: { tenantId },
  });

  // Champ vide sur une connexion qui a deja un jeton : on le conserve.
  let tokenEnc: string;
  if (token) {
    tokenEnc = encryptCisoToken(token);
  } else if (existing?.tokenEnc) {
    tokenEnc = existing.tokenEnc;
  } else if (existing) {
    return refus(
      "Jeton d'accès personnel obligatoire : cette connexion n'en a pas encore.",
    );
  } else {
    return refus(
      "Jeton d'accès personnel obligatoire pour une nouvelle connexion.",
    );
  }

  const settings = {
    baseUrl,
    tokenEnc,
    folderName,
    ownerEmail,
    verifySSL,
    createAppliedControls,
    createFindings,
    createRiskScenarios,
    syncOwnerAsActor,
    createIncidents,
    pushMetrologySamples,
    syncGroupsAsTeams,
    enableLiveMode,
    createWorkforceAsset,
    syncThreats,
    createDashboard,
  };

  // Un jeton est enregistre : le compte et le mot de passe d'une ancienne
  // connexion ne servent plus a rien, on ne garde pas un secret mort. Les
  // deux colonnes restent obligatoires dans le schema (cf. son commentaire) :
  // on y ecrit une chaine vide, jamais null.
  const sansAncienSecret = { username: "", passwordEnc: "" };
  await db.cisoAssistantConnection.upsert({
    where: { tenantId },
    create: { tenantId, ...settings, ...sansAncienSecret },
    update: { ...settings, ...sansAncienSecret },
  });

  await auditLog({
    action: AuditAction.CISO_CONNECTION_CONFIGURED,
    actor,
    tenantId,
    target: { type: "ciso_connection", label: baseUrl },
    message: `Connexion CISO Assistant ${existing ? "mise à jour" : "configurée"}`,
    metadata: { baseUrl, folderName, verifySSL, enableLiveMode },
  });

  revalidatePath("/admin/integrations/ciso-assistant");
  return { ok: true };
}

export async function testConnection(): Promise<{
  ok: boolean;
  message: string;
  detail?: string;
}> {
  const { tenantId, actor } = await requireAdmin();
  const conn = await db.cisoAssistantConnection.findUnique({
    where: { tenantId },
  });
  if (!conn) {
    return { ok: false, message: "Aucune connexion configurée" };
  }
  // Sans jeton (connexion enregistree avant ce mode de connexion), le test
  // ne tente rien et rend « connexion a reconfigurer ».
  const result = await testCisoConnection({
    baseUrl: conn.baseUrl,
    token: readCisoToken(conn) ?? "",
    folderName: conn.folderName,
    verifySSL: conn.verifySSL,
  });

  await db.cisoAssistantConnection.update({
    where: { tenantId },
    data: {
      lastTestedAt: new Date(),
      lastTestStatus: result.ok ? "ok" : result.reason,
      lastTestError: result.ok ? null : result.error.slice(0, 500),
    },
  });

  await auditLog({
    action: AuditAction.CISO_CONNECTION_TESTED,
    outcome: result.ok ? AuditOutcome.SUCCESS : AuditOutcome.FAILURE,
    severity: result.ok ? AuditSeverity.INFO : AuditSeverity.WARNING,
    actor,
    tenantId,
    target: { type: "ciso_connection", label: conn.baseUrl },
    message: result.ok
      ? `Connexion OK (${result.existingEvidences} evidences existantes)`
      : `Echec : ${result.reason}`,
    metadata: result.ok
      ? {
          folderId: result.folderId,
          existingEvidences: result.existingEvidences,
        }
      : { reason: result.reason },
  });

  revalidatePath("/admin/integrations/ciso-assistant");

  if (result.ok) {
    return {
      ok: true,
      message: `Connexion OK - folder « ${conn.folderName} » (${result.existingEvidences} evidence(s) existante(s)).`,
      detail: `ID interne : ${result.folderId}`,
    };
  }
  return {
    ok: false,
    message: `Échec : ${result.reason}`,
    detail: result.error.slice(0, 300),
  };
}

export async function deleteConnection(): Promise<{ ok: true }> {
  const { tenantId, actor } = await requireAdmin();
  const conn = await db.cisoAssistantConnection.findUnique({
    where: { tenantId },
  });
  if (!conn) return { ok: true };
  await db.cisoAssistantConnection.delete({ where: { tenantId } });
  await auditLog({
    action: AuditAction.CISO_CONNECTION_DELETED,
    actor,
    tenantId,
    target: { type: "ciso_connection", label: conn.baseUrl },
    message: "Connexion CISO Assistant supprimée",
  });
  revalidatePath("/admin/integrations/ciso-assistant");
  return { ok: true };
}

export async function startSync(formData: FormData): Promise<{
  runId: string;
}> {
  const { tenantId, actor } = await requireAdmin();
  const frameworkRaw = String(formData.get("framework") ?? "");
  if (!(SUPPORTED_FRAMEWORKS as readonly string[]).includes(frameworkRaw)) {
    throw new Error(`Framework non supporté : ${frameworkRaw}`);
  }
  const framework = frameworkRaw as FrameworkRef;

  // Garde-fou : pas plus d'un run "running" par tenant en parallele.
  const running = await db.cisoAssistantSyncRun.count({
    where: { tenantId, status: "running" },
  });
  if (running > 0) {
    throw new Error(
      "Une synchronisation est déjà en cours pour ce tenant. Attendez sa fin.",
    );
  }

  const { runId } = await runCisoSync({
    tenantId,
    framework,
    triggeredBy: actor.userId,
    actor,
  });

  revalidatePath("/admin/integrations/ciso-assistant");
  return { runId };
}
