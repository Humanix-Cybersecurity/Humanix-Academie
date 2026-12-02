"use server";
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Actions SUPERADMIN : noter, ou retirer, la trace d'un contrat de
// sous-traitance (DPA) signe HORS du produit.
//
// Pour les contrats Enterprise et les revendeurs, les CGV disent que le
// contrat « est signé avant la mise en service ». C'etait aussi le cas de
// toute commande passee avant leur version 1.1. Il n'y a alors rien a
// accepter en ligne, et l'export de conformite n'avait aucune trace a lire :
// ces organisations restaient « non evalue » sur les controles du contrat.
//
// L'operateur note ici la date de signature et une reference (ou la piece
// est conservee, ou son numero). La piece signee reste chez Humanix : le
// produit n'en garde que la trace, que lit lib/conformite/preuves.ts.
//
// SECURITE : role SUPERADMIN exige cote serveur, comme dans ./actions.ts.
// AUDIT : chaque ecriture va au journal, avec ce qui etait note avant.
// Une saisie refusee se lit dans ?error=, que la fiche affiche.

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { auditLog, AuditActions } from "@/lib/audit";
import { db } from "@/lib/db";
import { validerContratSigne } from "@/lib/legal/contrat-sous-traitance";

async function requireSuperadminSession() {
  const session = await auth();
  if (!session?.user || session.user.role !== "SUPERADMIN") {
    throw new Error("UNAUTHORIZED: SUPERADMIN required");
  }
  return session;
}

const fiche = (tenantId: string) => `/superadmin/tenants/${tenantId}`;
const jour = (date: Date | null) =>
  date ? date.toISOString().slice(0, 10) : null;

async function organisation(tenantId: string) {
  const tenant = tenantId
    ? await db.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          dpaSignedAt: true,
          dpaReference: true,
        },
      })
    : null;
  if (!tenant) redirect("/superadmin/tenants");
  return tenant;
}

export async function enregistrerContratSousTraitance(
  formData: FormData,
): Promise<void> {
  const session = await requireSuperadminSession();
  const acteur = session.user.email ?? "unknown";
  const tenant = await organisation(
    String(formData.get("tenantId") ?? "").trim(),
  );

  const saisie = validerContratSigne({
    date: formData.get("date"),
    reference: formData.get("reference"),
  });
  if (!saisie.ok)
    redirect(
      `${fiche(tenant.id)}?error=${encodeURIComponent(saisie.erreur)}#contrat`,
    );
  const { signeLe, reference } = saisie.valeur;

  await db.tenant.update({
    where: { id: tenant.id },
    data: {
      dpaSignedAt: signeLe,
      dpaReference: reference,
      dpaRecordedAt: new Date(),
      dpaRecordedBy: acteur,
    },
  });

  await auditLog({
    action: AuditActions.TENANT_UPDATED,
    actor: { userId: session.user.id, email: acteur, role: "SUPERADMIN" },
    tenantId: tenant.id,
    target: {
      type: "contrat_sous_traitance",
      id: tenant.id,
      label: tenant.name,
    },
    message: `Contrat de sous-traitance note : signe le ${jour(signeLe)}`,
    metadata: {
      slug: tenant.slug,
      signeLe: jour(signeLe),
      reference,
      avant: {
        signeLe: jour(tenant.dpaSignedAt),
        reference: tenant.dpaReference,
      },
    },
  });

  redirect(`${fiche(tenant.id)}?msg=contrat-enregistre#contrat`);
}

export async function retirerContratSousTraitance(
  formData: FormData,
): Promise<void> {
  const session = await requireSuperadminSession();
  const acteur = session.user.email ?? "unknown";
  const tenant = await organisation(
    String(formData.get("tenantId") ?? "").trim(),
  );

  if (!tenant.dpaSignedAt && !tenant.dpaReference)
    redirect(`${fiche(tenant.id)}?msg=contrat-absent#contrat`);

  await db.tenant.update({
    where: { id: tenant.id },
    data: {
      dpaSignedAt: null,
      dpaReference: null,
      dpaRecordedAt: null,
      dpaRecordedBy: null,
    },
  });

  await auditLog({
    action: AuditActions.TENANT_UPDATED,
    actor: { userId: session.user.id, email: acteur, role: "SUPERADMIN" },
    tenantId: tenant.id,
    target: {
      type: "contrat_sous_traitance",
      id: tenant.id,
      label: tenant.name,
    },
    message: "Note du contrat de sous-traitance retiree",
    metadata: {
      slug: tenant.slug,
      signeLe: null,
      reference: null,
      avant: {
        signeLe: jour(tenant.dpaSignedAt),
        reference: tenant.dpaReference,
      },
    },
  });

  redirect(`${fiche(tenant.id)}?msg=contrat-retire#contrat`);
}
