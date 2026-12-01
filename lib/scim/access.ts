// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Qui ecrit par SCIM, sur quels comptes, et ce qui en reste au journal.
//
// Une ecriture SCIM cree des comptes, leur donne un role jusqu'a ADMIN, les
// suspend ou les supprime. Elle demande donc :
//   1. une cle qui porte la portee "scim" (lib/api-scopes.ts), que seul un
//      compte ADMIN ou SUPERADMIN peut creer ;
//   2. une cible qui n'est pas SUPERADMIN : ce role est celui de l'operateur
//      de la plateforme, l'annuaire d'une organisation ne le gere pas ;
//   3. une ligne au journal d'audit de la console (/admin/audit) pour chaque
//      ecriture sensible, avec la cle d'API en guise d'auteur.

import { keyHasScope, type ApiAuthResult } from "@/lib/api-auth";
import { SCOPE_SCIM } from "@/lib/api-scopes";
import { auditLog, AuditActions } from "@/lib/audit";
import { scimError, type ScimError } from "@/lib/scim/types";

export type ScimWriteMethod = "POST" | "PUT" | "PATCH" | "DELETE";

/** Refus (403) d'une ecriture par une cle qui n'en a pas la portee. */
export function scimWriteRefusal(auth: ApiAuthResult): ScimError | null {
  if (keyHasScope(auth, SCOPE_SCIM)) return null;
  return scimError(
    403,
    "This API key is read-only. SCIM provisioning needs a key created with SCIM write access.",
  );
}

/** Refus (403) d'une ecriture sur un compte que SCIM ne gere pas. */
export function scimTargetRefusal(target: { role: string }): ScimError | null {
  if (target.role !== "SUPERADMIN") return null;
  return scimError(403, "This account is not managed through SCIM.");
}

type AuditedUser = {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  isActive: boolean;
};

type ScimChange = Partial<{ email: string; role: string; isActive: boolean }>;

function write(
  action: (typeof AuditActions)[keyof typeof AuditActions],
  user: { id: string; tenantId: string },
  label: string,
  method: ScimWriteMethod,
  apiKeyId: string | undefined,
  message: string,
  extra: Record<string, string> = {},
) {
  // auditLog ne leve jamais : un journal en panne ne bloque pas l'annuaire.
  void auditLog({
    action,
    tenantId: user.tenantId,
    target: { type: "user", id: user.id, label },
    message,
    metadata: { source: "scim", method, apiKeyId: apiKeyId ?? null, ...extra },
  });
}

/** Creation d'un compte par POST. */
export function auditScimCreated(
  user: { id: string; tenantId: string; email: string; role: string },
  apiKeyId: string | undefined,
) {
  write(
    AuditActions.USER_CREATED,
    user,
    user.email,
    "POST",
    apiKeyId,
    "Par l'annuaire (SCIM POST)",
    { role: user.role },
  );
}

/**
 * Ce qu'un PUT ou un PATCH a change de sensible : le role, l'adresse de
 * connexion, l'activation. Le nom et le service ne remplissent pas le journal.
 */
export function auditScimChange(
  before: AuditedUser,
  change: ScimChange,
  method: "PUT" | "PATCH",
  apiKeyId: string | undefined,
) {
  const by = `par l'annuaire (SCIM ${method})`;
  const label = change.email ?? before.email;
  if (change.role !== undefined && change.role !== before.role) {
    write(
      AuditActions.USER_ROLE_CHANGED,
      before,
      label,
      method,
      apiKeyId,
      `Role: ${before.role} -> ${change.role}, ${by}`,
      { from: before.role, to: change.role },
    );
  }
  if (change.email !== undefined && change.email !== before.email) {
    write(
      AuditActions.USER_UPDATED,
      before,
      label,
      method,
      apiKeyId,
      `Adresse de connexion changee, ${by}`,
      { field: "email", from: before.email, to: change.email },
    );
  }
  if (change.isActive !== undefined && change.isActive !== before.isActive) {
    write(
      change.isActive
        ? AuditActions.USER_ACTIVATED
        : AuditActions.USER_SUSPENDED,
      before,
      label,
      method,
      apiKeyId,
      `Par l'annuaire (SCIM ${method})`,
    );
  }
}

/** Suspension (DELETE) ou suppression definitive (DELETE ?hard=true). */
export function auditScimRemoved(
  before: AuditedUser,
  hard: boolean,
  apiKeyId: string | undefined,
) {
  if (!hard && !before.isActive) return; // deja suspendu : rien n'a change
  write(
    hard ? AuditActions.USER_DELETED : AuditActions.USER_SUSPENDED,
    before,
    before.email,
    "DELETE",
    apiKeyId,
    "Par l'annuaire (SCIM DELETE)",
  );
}
