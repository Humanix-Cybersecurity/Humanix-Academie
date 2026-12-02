// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le contrat de sous-traitance (DPA, article 28 du RGPD) : ce que le produit
// sait de sa conclusion avec une organisation, et qui peut en laisser la
// trace.
//
// DEUX CHEMINS, QUE LES CGV DISTINGUENT (app/cgv/page.tsx)
//
//   1. Offre souscrite EN LIGNE : le contrat « est accepté avec les présentes
//      CGV lors de la commande ». Trace : Tenant.cgvAcceptedAt et cgvVersion,
//      ecrits a la souscription, ou quand le compte ADMIN d'une organisation
//      deja abonnee accepte la version en vigueur (/admin/billing).
//      Vrai seulement depuis la version 1.1 des CGV (2026-09-27) : avant,
//      elles disaient le contrat signe a part. Voir cgvEmportentLeContrat.
//
//   2. Contrat Enterprise, revendeur, commande anterieure a la 1.1 : le
//      contrat « est signé avant la mise en service », hors du produit.
//      Trace : Tenant.dpaSignedAt et dpaReference, notes par l'operateur de
//      la plateforme (/superadmin/tenants/[id]). La piece signee reste chez
//      Humanix : le produit n'en garde que la date et la reference.
//
// Ce module n'importe que les versions des documents : la console (composants
// serveur) et la regle des preuves (lib/conformite/preuves.ts) s'en servent.

import {
  CGV_VERSION,
  DOCUMENTS_LEGAUX,
  cgvEmportentLeContrat,
} from "@/lib/legal/versions";

/** Ce que l'organisation porte comme traces du contrat. */
export type TraceContrat = {
  cgvVersion: string | null;
  cgvAcceptedAt: Date | null;
  dpaSignedAt: Date | null;
  dpaReference: string | null;
};

export type PreuveContrat =
  | { par: "signature"; le: Date; reference: string | null }
  | { par: "cgv"; le: Date; version: string };

/**
 * La preuve que le produit a du contrat, ou null. Une signature notee par
 * l'operateur prime : c'est la piece la plus precise. Des CGV acceptees en
 * ligne ne prouvent le contrat que si leur version l'emporte.
 */
export function preuveDuContrat(trace: TraceContrat): PreuveContrat | null {
  if (trace.dpaSignedAt)
    return {
      par: "signature",
      le: trace.dpaSignedAt,
      reference: trace.dpaReference,
    };
  if (
    trace.cgvAcceptedAt &&
    trace.cgvVersion &&
    cgvEmportentLeContrat(trace.cgvVersion)
  )
    return { par: "cgv", le: trace.cgvAcceptedAt, version: trace.cgvVersion };
  return null;
}

/**
 * L'organisation a-t-elle souscrit en ligne ? C'est le seul cas ou les CGV
 * disent le contrat accepte avec elles : l'acceptation en ligne n'est
 * proposee qu'a ces organisations.
 */
export function abonneeEnLigne(tenant: {
  paymentProvider: string | null;
}): boolean {
  return tenant.paymentProvider === "mollie";
}

/** La version en vigueur des CGV est-elle deja acceptee ? */
export function cgvEnVigueurAcceptees(tenant: {
  cgvVersion: string | null;
  cgvAcceptedAt: Date | null;
}): boolean {
  return Boolean(tenant.cgvAcceptedAt) && tenant.cgvVersion === CGV_VERSION;
}

/**
 * La phrase que coche le compte ADMIN. C'est un engagement contractuel : elle
 * nomme l'organisation, la version, sa date et le contrat. Elle est affichee
 * telle quelle, et recopiee telle quelle au journal d'audit.
 */
export function phraseAcceptationCgv(nomOrganisation: string): string {
  const { version, date } = DOCUMENTS_LEGAUX.cgv;
  return `Au nom de ${nomOrganisation}, j'accepte les conditions générales de vente dans leur version ${version} du ${date}, et le contrat de sous-traitance (article 28 du RGPD) qui en fait partie.`;
}

const LONGUEUR_REFERENCE = 200;

/**
 * Ce que l'operateur note d'un contrat signe hors du produit : la date de
 * signature (pas dans le futur) et une reference, qui dit quelle piece le
 * prouve.
 */
export function validerContratSigne(
  saisie: { date: unknown; reference: unknown },
  aujourdHui: Date = new Date(),
):
  | { ok: true; valeur: { signeLe: Date; reference: string } }
  | { ok: false; erreur: string } {
  const date = typeof saisie.date === "string" ? saisie.date.trim() : "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const signeLe = m ? new Date(`${date}T00:00:00.000Z`) : null;
  // Date.parse accepte "2026-02-30" en le decalant : on exige l'aller-retour.
  if (
    !signeLe ||
    Number.isNaN(signeLe.getTime()) ||
    signeLe.toISOString().slice(0, 10) !== date
  )
    return {
      ok: false,
      erreur: "Date de signature attendue au format AAAA-MM-JJ.",
    };
  if (
    signeLe.toISOString().slice(0, 10) > aujourdHui.toISOString().slice(0, 10)
  )
    return {
      ok: false,
      erreur: "La date de signature ne peut pas être dans le futur.",
    };

  const reference = (
    typeof saisie.reference === "string" ? saisie.reference : ""
  )
    .trim()
    .slice(0, LONGUEUR_REFERENCE);
  if (!reference)
    return {
      ok: false,
      erreur:
        "Référence attendue : où la pièce signée est conservée, ou son numéro.",
    };
  return { ok: true, valeur: { signeLe, reference } };
}
