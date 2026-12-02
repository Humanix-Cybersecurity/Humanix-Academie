"use server";
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Acceptation des CGV en vigueur par une organisation deja abonnee.
//
// Les CGV disent que le contrat de sous-traitance (DPA) « est accepté avec les
// présentes CGV lors de la commande » pour les offres souscrites en ligne. La
// souscription en garde la trace (Tenant.cgvVersion, Tenant.cgvAcceptedAt).
// Une organisation abonnee avant la version 1.1 des CGV, ou avant que cette
// trace existe, n'en a aucune : son compte ADMIN l'accepte ici.
//
// C'EST UN ENGAGEMENT CONTRACTUEL
//   - seul le compte ADMIN de l'organisation le prend. Ni RSSI, ni
//     l'operateur de la plateforme (SUPERADMIN), qui serait juge et partie ;
//   - seulement pour une organisation abonnee en ligne : les contrats
//     Enterprise et revendeurs se signent a part, et l'operateur en note la
//     date (app/superadmin/tenants/[id]/contrat-actions.ts) ;
//   - seulement sur une case cochee, dont la phrase est affichee puis gardee
//     telle quelle au journal d'audit, avec la personne et la date ;
//   - une version deja acceptee n'est jamais reecrite : sa date fait foi.
//
// Un refus se lit dans l'adresse de retour (?cgv=...), que la page affiche :
// le message d'une erreur levee par une action serveur est remplace par un
// texte generique en production.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { auditLog, AuditActions } from "@/lib/audit";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { db } from "@/lib/db";
import {
  abonneeEnLigne,
  cgvEnVigueurAcceptees,
  phraseAcceptationCgv,
} from "@/lib/legal/contrat-sous-traitance";
import { CGV_VERSION, DOCUMENTS_LEGAUX } from "@/lib/legal/versions";

const CHEMIN = "/admin/billing";
const retour = (etat: string) => `${CHEMIN}?cgv=${etat}#cgv`;

export async function accepterCgvEnVigueur(donnees: FormData): Promise<void> {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || role !== "ADMIN") redirect("/admin");

  const tenantId = await getCurrentTenantId();
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      paymentProvider: true,
      cgvVersion: true,
      cgvAcceptedAt: true,
    },
  });
  if (!tenant) redirect("/admin");

  if (!abonneeEnLigne(tenant)) redirect(retour("hors-ligne"));
  if (cgvEnVigueurAcceptees(tenant)) redirect(retour("deja"));
  // Une case a cocher envoie "on". Rien d'autre ne vaut acceptation.
  if (donnees.get("accepte") !== "on") redirect(retour("a-cocher"));

  const accepteesLe = new Date();
  await db.tenant.update({
    where: { id: tenant.id },
    data: { cgvVersion: CGV_VERSION, cgvAcceptedAt: accepteesLe },
  });

  await auditLog({
    action: AuditActions.TENANT_UPDATED,
    outcome: "SUCCESS",
    severity: "INFO",
    tenantId: tenant.id,
    actor: {
      userId: session.user.id,
      email: session.user.email ?? null,
      role,
    },
    target: { type: "cgv", id: tenant.id, label: tenant.name },
    message: `CGV acceptees en ligne (version ${CGV_VERSION})`,
    metadata: {
      version: CGV_VERSION,
      dateDuDocument: DOCUMENTS_LEGAUX.cgv.date,
      versionPrecedente: tenant.cgvVersion,
      accepteesLe: accepteesLe.toISOString(),
      texte: phraseAcceptationCgv(tenant.name),
    },
  });

  revalidatePath(CHEMIN);
  redirect(retour("acceptees"));
}
