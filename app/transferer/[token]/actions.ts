"use server";
// SPDX-License-Identifier: AGPL-3.0-or-later
// Actions serveur pour la page /transferer/[token].
//
// SECURITE :
//  - L'acceptation/refus DOIT etre faite par l'utilisateur cible
//    connecte avec son email = celui de la demande. On verifie cela
//    cote serveur, jamais cote client.
//  - Le token a 7 jours d'expiration et est invalide apres usage.
//  - Le role du compte dans l'espace rejoint est celui que porte la
//    demande, jamais celui que le compte avait ailleurs.
//  - Le compte rejoint l'espace sans les moyens de connexion qu'il avait :
//    il se rouvre par un lien envoye a son adresse, et les sessions
//    ouvertes avant le rattachement se ferment (lib/moyens-de-connexion.ts,
//    lib/session-compte.ts).
//  - Audit log a chaque action.

import { revalidatePath } from "next/cache";
import type { Role } from "@prisma/client";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { auditLog, AuditActions } from "@/lib/audit";
import { retirerMoyensDeConnexion } from "@/lib/moyens-de-connexion";
import { getEffectiveRole } from "@/lib/tenant-membership";
import { peutEncoreAttribuer } from "@/lib/transfer-requests/role";

export type TransferActionResult =
  | { ok: true; action: "accepted" | "rejected" }
  | {
      ok: false;
      reason:
        | "not_found"
        | "expired"
        | "already_processed"
        | "unauthorized"
        | "wrong_account"
        | "no_longer_valid"
        | "not_transferable";
    };

type LoadedRequest = {
  id: string;
  requestedByUserId: string;
  requestedByTenantId: string;
  targetEmail: string;
  role: Role;
  status: string;
  expiresAt: Date;
};

type LoadCheckResult =
  | { ok: true; req: LoadedRequest }
  | { ok: false; reason: "not_found" | "already_processed" | "expired" };

async function loadAndCheckRequest(token: string): Promise<LoadCheckResult> {
  const req = await db.tenantTransferRequest.findUnique({
    where: { token },
    select: {
      id: true,
      requestedByUserId: true,
      requestedByTenantId: true,
      targetEmail: true,
      role: true,
      status: true,
      expiresAt: true,
    },
  });
  if (!req) return { ok: false, reason: "not_found" };
  if (req.status !== "PENDING") {
    return { ok: false, reason: "already_processed" };
  }
  if (req.expiresAt < new Date()) {
    // Marquage best-effort de l'expiration (idempotent)
    await db.tenantTransferRequest.update({
      where: { id: req.id },
      data: { status: "EXPIRED" },
    });
    return { ok: false, reason: "expired" };
  }
  return { ok: true, req };
}

export async function acceptTransfer(
  token: string,
): Promise<TransferActionResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, reason: "unauthorized" };
  }
  const sessionEmail = session.user.email.toLowerCase();

  const check = await loadAndCheckRequest(token);
  if (!check.ok) return check;
  const { req } = check;

  if (req.targetEmail.toLowerCase() !== sessionEmail) {
    return { ok: false, reason: "wrong_account" };
  }

  const userId = session.user.id as string;

  // Le compte tel qu'il est en base, pas tel que la session le decrit : c'est
  // de la que partent l'espace quitte et le role remplace.
  const compte = await db.user.findUnique({
    where: { id: userId },
    select: { tenantId: true, role: true },
  });
  if (!compte) return { ok: false, reason: "unauthorized" };

  // Un compte qui administre la plateforme n'appartient pas a un espace
  // client : il ne se rattache pas par invitation, et son role ne se
  // remplace pas ici. Il rejoint un espace par un acces externe.
  if (compte.role === "SUPERADMIN") {
    return { ok: false, reason: "not_transferable" };
  }

  // Le role de la demande a ete verifie le jour de l'invitation. On rejoue
  // la regle aujourd'hui : si le compte qui a lance la demande a ete
  // suspendu, retrograde ou a quitte l'espace, elle ne vaut plus.
  const roleDemandeur = await getEffectiveRole(
    req.requestedByUserId,
    req.requestedByTenantId,
  );
  if (!peutEncoreAttribuer(roleDemandeur, req.role)) {
    await db.tenantTransferRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: { status: "REVOKED" },
    });
    await auditLog({
      action: AuditActions.TRANSFER_REQUEST_REVOKED,
      actor: { userId, email: sessionEmail, role: compte.role },
      tenantId: req.requestedByTenantId,
      target: { type: "transfer_request", id: req.id, label: req.targetEmail },
      message:
        "Demande annulee a l'acceptation : le compte qui l'a lancee ne peut plus attribuer ce role",
      metadata: { role: req.role, requestedByUserId: req.requestedByUserId },
    });
    return { ok: false, reason: "no_longer_valid" };
  }

  // Changement d'espace. Les progres, certificats, achievements restent
  // attaches au User.id donc tout suit. En revanche ce que le compte tenait
  // de l'espace quitte ne suit pas : ses groupes sont retires, et son role
  // devient celui de la demande. Ses moyens de connexion non plus : la
  // demande a ete acceptee par qui recoit le courrier a cette adresse, et
  // c'est tout ce que l'espace rejoint sait de ce compte.
  const previousTenantId = compte.tenantId;

  const acceptee = await db.$transaction(async (tx) => {
    // On prend la demande d'abord, et seulement si elle est encore en
    // attente : une demande annulee ou deja traitee entre la lecture et
    // l'ecriture ne s'applique pas, et deux acceptations simultanees n'en
    // font qu'une.
    const prise = await tx.tenantTransferRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    if (prise.count !== 1) return false;
    // Retire les memberships de groupes de l'ancien tenant
    await tx.userGroup.deleteMany({
      where: { userId, group: { tenantId: previousTenantId } },
    });
    // Bascule de l'espace ET du role, dans la meme ecriture.
    await tx.user.update({
      where: { id: userId },
      data: { tenantId: req.requestedByTenantId, role: req.role },
    });
    await retirerMoyensDeConnexion(tx, userId);
    // Annule toutes les autres demandes en attente pour ce meme email
    // (un seul rattachement actif a la fois).
    await tx.tenantTransferRequest.updateMany({
      where: {
        targetEmail: req.targetEmail,
        status: "PENDING",
        id: { not: req.id },
      },
      data: { status: "REVOKED" },
    });
    return true;
  });
  if (!acceptee) return { ok: false, reason: "already_processed" };

  await auditLog({
    action: AuditActions.TRANSFER_REQUEST_ACCEPTED,
    // Le role de l'acteur est celui qu'il a dans l'espace dont c'est le
    // journal, c'est-a-dire celui de la demande.
    actor: { userId, email: sessionEmail, role: req.role },
    tenantId: req.requestedByTenantId,
    target: { type: "transfer_request", id: req.id, label: req.targetEmail },
    message: `Role dans l'espace : ${req.role}`,
    metadata: {
      previousTenantId,
      newTenantId: req.requestedByTenantId,
      role: req.role,
      requestedByUserId: req.requestedByUserId,
      signIn: "reset",
    },
  });

  revalidatePath("/admin/utilisateurs");
  revalidatePath("/");
  return { ok: true, action: "accepted" };
}

export async function rejectTransfer(
  token: string,
): Promise<TransferActionResult> {
  const session = await auth();
  // On autorise le refus meme non-connecte si la cible n'est pas
  // l'utilisateur courant : c'est un consentement negatif, pas une
  // action sensible. Mais on logue toujours qui a refuse.
  const sessionEmail = session?.user?.email?.toLowerCase() ?? null;

  const check = await loadAndCheckRequest(token);
  if (!check.ok) return check;
  const { req } = check;

  // Si l'utilisateur est connecte avec un autre email, on refuse :
  // le refus doit etre fait par l'utilisateur cible ou en non-auth.
  if (sessionEmail && sessionEmail !== req.targetEmail.toLowerCase()) {
    return { ok: false, reason: "wrong_account" };
  }

  await db.tenantTransferRequest.update({
    where: { id: req.id },
    data: { status: "REJECTED", rejectedAt: new Date() },
  });

  await auditLog({
    action: AuditActions.TRANSFER_REQUEST_REJECTED,
    actor: sessionEmail
      ? {
          userId: (session?.user?.id as string) || "anonymous",
          email: sessionEmail,
          role: (session?.user?.role as string) || "LEARNER",
        }
      : { userId: "anonymous", email: undefined, role: "ANONYMOUS" },
    tenantId: req.requestedByTenantId,
    target: { type: "transfer_request", id: req.id, label: req.targetEmail },
  });

  return { ok: true, action: "rejected" };
}
