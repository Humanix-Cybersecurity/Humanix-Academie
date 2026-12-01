"use server";
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Cles d'API de l'organisation.
//
// Une cle de LECTURE se cree des le role RSSI. Une cle qui ECRIT par SCIM
// cree des comptes et leur donne un role jusqu'a ADMIN : seul un compte ADMIN
// ou SUPERADMIN peut en creer une. La portee se decide ici, d'apres une case
// du formulaire et le role de la session : jamais d'apres un champ libre.
// Creation, revocation et suppression vont au journal d'audit.
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { auditLog, AuditActions } from "@/lib/audit";
import { roleCanCreateScimKey, scopesOfNewKey } from "@/lib/api-scopes";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { db } from "@/lib/db";
import { generateApiKey } from "@/lib/crypto";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) throw new Error("unauthorized");
  const role = session.user!.role;
  if (role !== "ADMIN" && role !== "RSSI" && role !== "SUPERADMIN")
    throw new Error("forbidden");
  return {
    tenantId: await getCurrentTenantId(),
    role,
    actor: {
      userId: session.user!.id ?? null,
      email: session.user!.email ?? null,
      role,
    },
  };
}

export async function createApiKey(
  formData: FormData,
): Promise<{ plain: string; prefix: string; name: string }> {
  const { tenantId, role, actor } = await requireAdmin();
  const name = (formData.get("name") as string) || "Sans nom";
  // Une case a cocher envoie "on". Rien d'autre ne vaut demande d'ecriture.
  const scim = formData.get("scim") === "on";
  if (scim && !roleCanCreateScimKey(role)) throw new Error("forbidden");
  const scopes = scopesOfNewKey({ scim });
  const expiresInDays = parseInt(
    (formData.get("expiresInDays") as string) || "0",
    10,
  );

  const { plain, prefix, hashed } = generateApiKey();
  const expiresAt =
    expiresInDays > 0
      ? new Date(Date.now() + expiresInDays * 24 * 3600 * 1000)
      : null;

  const created = await db.apiKey.create({
    data: { tenantId, name, prefix, hashedKey: hashed, scopes, expiresAt },
  });
  await auditLog({
    action: AuditActions.API_KEY_CREATED,
    actor,
    tenantId,
    target: { type: "api_key", id: created.id, label: name },
    metadata: { scopes, prefix, expiresAt: expiresAt?.toISOString() ?? null },
  });

  revalidatePath("/admin/api-keys");
  return { plain, prefix, name };
}

export async function revokeApiKey(id: string) {
  const { tenantId, actor } = await requireAdmin();
  const k = await db.apiKey.findUnique({ where: { id } });
  if (!k || k.tenantId !== tenantId) throw new Error("not_found");
  await db.apiKey.update({ where: { id }, data: { isActive: false } });
  await auditLog({
    action: AuditActions.API_KEY_REVOKED,
    actor,
    tenantId,
    target: { type: "api_key", id, label: k.name },
    message: "Cle revoquee",
  });
  revalidatePath("/admin/api-keys");
  return { ok: true };
}

export async function deleteApiKey(id: string) {
  const { tenantId, actor } = await requireAdmin();
  const k = await db.apiKey.findUnique({ where: { id } });
  if (!k || k.tenantId !== tenantId) throw new Error("not_found");
  await db.apiKey.delete({ where: { id } });
  await auditLog({
    action: AuditActions.API_KEY_REVOKED,
    actor,
    tenantId,
    target: { type: "api_key", id, label: k.name },
    message: "Cle supprimee",
  });
  revalidatePath("/admin/api-keys");
  return { ok: true };
}
