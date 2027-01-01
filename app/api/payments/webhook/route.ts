// SPDX-License-Identifier: AGPL-3.0-or-later
//
// POST /api/payments/webhook
//
// Webhook Mollie. Modele PULL : Mollie envoie juste un `id` (form-encoded
// dans le body), on doit fetch la ressource via Mollie API pour avoir l'etat
// reel. Pas de signature HMAC : la securite vient du fait que retrieve
// requiert notre cle API secrete (un attaquant qui spam le webhook ne peut
// rien lire).
//
// Types d'event geres :
//   - Payment (tr_xxx) :
//       sequenceType=first  + paid    -> creer Subscription + provisionner tenant
//                                        (si rien n'a pu etre applique :
//                                        abonnement arrete, plateforme prevenue)
//       sequenceType=first  + failed  -> log, pas de provisionnement
//       sequenceType=recurring + paid -> mettre a jour subscription period
//       sequenceType=recurring + failed -> marquer tenant past_due
//   - Subscription (sub_xxx) :
//       canceled                       -> rebascule tenant sur starter
//
// Idempotence : BillingEvent.providerEventId = mollieId + "_" + status pour
// distinguer paid vs failed sur le meme payment.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { facturerPaiement } from "@/lib/facturation/au-paiement";
import { reprendreCoordonnees } from "@/lib/facturation/en-attente";
import {
  alerterPaiementSansSuite,
  type SortAbonnement,
  type SortAlerte,
  type TentativeArret,
} from "@/lib/facturation/paiement-sans-suite";
import type { PlanId } from "@/lib/plans";
import { auditLog, AuditActions } from "@/lib/audit";
import {
  getPayment,
  getSubscription,
  getMollieCustomer,
  cancelSubscription,
  createSubscriptionForCustomer,
  prochaineEcheance,
  mollieAmountForPlan,
  molliePaymentIsPaid,
  molliePaymentIsFailed,
  mollieStatusToSubscription,
  type MolliePaymentResource,
} from "@/lib/mollie";
import { provisionTenantWithAdmin } from "@/lib/tenant-provisioning";
import { signIn } from "@/lib/auth";
import { isPlanId } from "@/lib/plans";
import { getAppBaseUrl } from "@/lib/subdomain-tenant";

export const dynamic = "force-dynamic";

// Pentest fix #7 (2026-05-24) - try/catch global :
//
// AVANT : si getPayment(tr_inconnu) throw (cas habituel quand un attaquant
// pousse un id factice, ou quand l'API Mollie a un timeout), le handler
// remontait l'exception en HTTP 500. Probleme double :
//   1. Fingerprint : un 500 sur le webhook signale un endpoint actif et
//      vulnerable a l'envoi d'ids forges (recon facile).
//   2. DoS Mollie : Mollie retry le webhook automatiquement sur HTTP non-2xx,
//      ce qui peut saturer notre quota API si l'erreur persiste (et nous
//      facturer 1k+ appels gratuits par jour).
//
// APRES : on encapsule tout le dispatch dans un try/catch qui :
//   - retourne TOUJOURS 200 a Mollie (pas de retry, pas de fingerprint)
//   - logge en interne via console + table BillingEvent (status=error)
//   - persiste l'erreur pour investigation sans bloquer le flux
//
// Note : la vraie defense reste l'authenticite par retrieve (cle API
// secrete obligatoire) - l'attaquant qui force un tr_xxx ne peut rien
// LIRE de la ressource. Le try/catch global est une defense-en-profondeur
// contre le DoS et le fingerprint.

export async function POST(req: Request) {
  try {
    // Mollie POST body est form-encoded : id=tr_xxx (ou sub_xxx)
    const rawBody = await req.text();
    const params = new URLSearchParams(rawBody);
    const resourceId = params.get("id");

    if (!resourceId) {
      // Pas un retry Mollie (qui aurait au minimum un id meme invalide) :
      // soit un scan offensif, soit un misconfig. On retourne 400 pour
      // ne pas dissimuler un bug cote Mollie.
      return NextResponse.json({ error: "missing_id" }, { status: 400 });
    }

    // Dispatch par prefix de l'id
    if (resourceId.startsWith("tr_")) {
      return await handlePaymentEvent(resourceId);
    }
    if (resourceId.startsWith("sub_")) {
      return await handleSubscriptionEvent(resourceId);
    }
    // Inconnu (mol_, mdt_, etc.) - on retourne 200 pour eviter Mollie retry indefini
    return NextResponse.json({ received: true, ignored: true });
  } catch (err) {
    // Fallback ultime : on logge cote serveur et on retourne 200 pour
    // que Mollie ne retry pas. Mieux vaut un evenement non traite (qu'on
    // peut recuperer manuellement via leur dashboard) qu'un retry-storm.
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("[mollie-webhook] uncaught error", err);
    try {
      // Persiste l'erreur pour audit interne (best-effort, ne propage pas
      // une nouvelle exception si la BDD est down).
      await db.billingEvent.create({
        data: {
          provider: "mollie",
          providerEventId: `unhandled_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          type: "webhook.unhandled_error",
          tenantId: null,
          payload: { error: errorMessage } as object,
          status: "error",
          errorMessage,
          providerCreatedAt: new Date(),
        },
      });
    } catch (logErr) {
      console.error("[mollie-webhook] failed to log uncaught error", logErr);
    }
    return NextResponse.json({ received: true, internal_error: true });
  }
}

async function handlePaymentEvent(paymentId: string) {
  // 1. Fetch la ressource Mollie (verifie l'authenticite implicitement)
  const payment = await getPayment(paymentId);
  if (!payment) {
    // Mollie envoie parfois des webhooks pour des ressources que l'API ne
    // retourne pas tout de suite (race condition). On retourne 200 pour ne
    // pas declencher de retry brutal.
    return NextResponse.json({ received: true, not_found: true });
  }

  // 2. Idempotence : on cle sur "{paymentId}_{status}" pour distinguer
  //    les transitions (paid puis chargeback par ex.).
  const eventKey = `${payment.id}_${payment.status}`;
  const existing = await db.billingEvent.findUnique({
    where: { providerEventId: eventKey },
  });
  if (existing) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  let status: "applied" | "ignored" | "error" = "ignored";
  let errorMessage: string | null = null;
  let abonnement: SortAbonnement | null = null;
  let tenantId: string | null = payment.metadata.tenantId ?? null;
  // Achat sans compte : l'espace que la base rattache deja a ce client Mollie,
  // s'il y en a un. Le courrier du filet le nomme, pour qu'on n'en ouvre pas
  // un second.
  let espaceDuClient: string | null = null;
  // Si pas de tenantId en metadata (cas anonymous-inscription), on resout
  // via le paymentCustomerId.
  if (
    (!tenantId || tenantId === "anonymous-inscription") &&
    payment.customerId
  ) {
    const t = await db.tenant.findUnique({
      where: { paymentCustomerId: payment.customerId },
      select: { id: true },
    });
    tenantId = t?.id ?? null;
    espaceDuClient = tenantId;
  }

  try {
    if (molliePaymentIsPaid(payment.status)) {
      if (payment.sequenceType === "first") {
        // First payment OK : mandate cree cote Mollie, on peut maintenant
        // creer la Subscription pour les charges recurrentes + provisionner.
        const handled = await onFirstPaymentPaid(payment);
        tenantId = handled.tenantId ?? tenantId;
        status = handled.status;
        errorMessage = handled.errorMessage;
        abonnement = handled.abonnement ?? null;
      } else {
        // Recurring : Mollie a charge automatiquement via mandate. On met
        // a jour la periode courante + statut active.
        if (tenantId) {
          await db.tenant.update({
            where: { id: tenantId },
            data: { subscriptionStatus: "active" },
          });
          status = "applied";
        }
      }
    } else if (molliePaymentIsFailed(payment.status)) {
      if (payment.sequenceType === "first") {
        // First payment failed : on log mais ne fait rien (pas de tenant
        // a marquer past_due puisqu'on n'en a jamais cree).
        status = "ignored";
      } else if (tenantId) {
        await db.tenant.update({
          where: { id: tenantId },
          data: { subscriptionStatus: "past_due" },
        });
        status = "applied";
      }
    }
  } catch (err: unknown) {
    status = "error";
    errorMessage = err instanceof Error ? err.message : String(err);
  }

  // --- Facturation -------------------------------------------------------
  // Apres l'encaissement, jamais avant : on ne facture que ce qui est paye.
  // `facturerPaiement` ne leve JAMAIS (cf. son en-tete) -- un probleme de
  // facture ne doit pas faire rejouer le webhook, donc reprovisionner.
  let facturation: string | null = null;
  if (molliePaymentIsPaid(payment.status) && tenantId) {
    const r = await facturerPaiement({
      tenantId,
      paiementRef: payment.id,
      montantValeur: payment.amount.value,
      presteeLe: payment.paidAt ? new Date(payment.paidAt) : new Date(),
    });
    facturation = r.etat === "emise" ? r.numero : `${r.etat}:${r.motif}`;
  }

  // --- Filet -------------------------------------------------------------
  // Un premier paiement encaisse que rien n'a pu appliquer : ni espace
  // ouvert, ni espace mis a jour. La suite est un geste humain (rembourser,
  // ou ouvrir l'espace a la main) : la plateforme est prevenue, au lieu de
  // laisser l'evenement en erreur dans un journal que personne ne lit.
  // `alerterPaiementSansSuite` ne leve JAMAIS et n'attend pas le service
  // d'envoi au-dela de son delai (cf. son en-tete).
  let filet: { abonnement: SortAbonnement | null; alerte: SortAlerte } | null =
    null;
  if (
    status === "error" &&
    molliePaymentIsPaid(payment.status) &&
    payment.sequenceType === "first"
  ) {
    const md = payment.metadata;
    const alerte = await alerterPaiementSansSuite({
      paiementId: payment.id,
      clientMollie: payment.customerId,
      evenement: eventKey,
      montant: payment.amount,
      plan: md.plan ?? "",
      cycle: md.billing ?? "monthly",
      sieges: md.seats ?? "",
      // Achat sans compte : ce que la personne a saisi sur /souscrire.
      organisation: md.organization,
      adresse: md.email,
      // Changement d'offre : l'espace qui a paye.
      espaceId:
        md.tenantId && md.tenantId !== "anonymous-inscription"
          ? md.tenantId
          : undefined,
      espaceDuClient,
      motif: errorMessage ?? "erreur",
      abonnement,
      facturation,
    });
    filet = { abonnement, alerte };
  }

  // Persistence event pour idempotence + audit
  await db.billingEvent.create({
    data: {
      provider: "mollie",
      providerEventId: eventKey,
      type: `payment.${payment.status}`,
      tenantId,
      payload: {
        ...(payment as unknown as object),
        // Trace de facturation : permet de retrouver, depuis le journal des
        // paiements, ceux qui attendent encore une facture.
        _facturation: facturation,
        // Trace du filet : ce qu'il est advenu de l'abonnement et de l'alerte.
        ...(filet ? { _filet: filet } : {}),
      },
      status,
      errorMessage,
      providerCreatedAt: new Date(payment.createdAt),
    },
  });

  if (status === "applied" && tenantId) {
    await auditLog({
      action: molliePaymentIsPaid(payment.status)
        ? payment.sequenceType === "first"
          ? AuditActions.BILLING_SUBSCRIPTION_CREATED
          : AuditActions.BILLING_SUBSCRIPTION_UPDATED
        : AuditActions.BILLING_PAYMENT_FAILED,
      actor: { email: "mollie-webhook" },
      tenantId,
      target: { type: "payment", id: tenantId, label: payment.status },
      message: `Mollie payment ${payment.status} (${payment.sequenceType})`,
      metadata: { paymentId: payment.id, amount: payment.amount.value },
    });
  }

  if (status === "error") {
    return NextResponse.json(
      { error: errorMessage ?? "erreur" },
      { status: 500 },
    );
  }
  return NextResponse.json({ received: true });
}

type PaiementAvecClient = MolliePaymentResource & { customerId: string };

function aUnClient(p: MolliePaymentResource): p is PaiementAvecClient {
  return Boolean(p.customerId);
}

type IssuePremierPaiement = {
  tenantId: string | null;
  status: "applied" | "ignored" | "error";
  errorMessage: string | null;
  /** Paiement en erreur : ce que le filet a fait de l'abonnement cree. */
  abonnement?: SortAbonnement;
};

/**
 * First payment paid : on cree la Subscription pour les charges recurrentes,
 * et si tenant inexistant (cas anonymous-inscription depuis /tarifs) on
 * provisionne tenant + ADMIN + magic link de bienvenue.
 *
 * FILET : si le paiement ne peut pas etre applique, l'abonnement cree a
 * l'instant est arrete, sauf si la base dit qu'un espace le porte deja
 * (cf. plus bas).
 */
async function onFirstPaymentPaid(
  payment: MolliePaymentResource,
): Promise<IssuePremierPaiement> {
  const md = payment.metadata;
  const planRaw = md.plan ?? "";
  const billingRaw = md.billing ?? "monthly";
  const seatsRaw = Number.parseInt(md.seats ?? "0", 10);
  const billing: "monthly" | "annual" =
    billingRaw === "annual" ? "annual" : "monthly";

  if (!isPlanId(planRaw) || !aUnClient(payment)) {
    return {
      tenantId: null,
      status: "error",
      errorMessage: "metadata_invalide_ou_customer_manquant",
    };
  }

  // 1. Creer la Subscription pour les charges recurrentes a venir
  const pricing = mollieAmountForPlan(planRaw, billing, seatsRaw || 1);
  // Webhook URL PERSISTEE cote Mollie pour toutes les charges recurrentes.
  // SECURITE (#739) : on la derive de la config serveur, JAMAIS du header Host
  // client. Sinon un attaquant qui devance le webhook legitime avec un Host
  // forge redirige durablement les notifications de facturation.
  const webhookUrl = `${getAppBaseUrl()}/api/payments/webhook`;

  let subscriptionId: string | null = null;
  try {
    const sub = await createSubscriptionForCustomer({
      customerId: payment.customerId,
      amount: pricing.amount,
      interval: pricing.interval,
      description: pricing.description,
      webhookUrl,
      // SANS CETTE DATE, LE CLIENT PAIE DEUX FOIS SON PREMIER MOIS : le
      // paiement `first` ci-dessus a deja encaisse la periode en cours, et
      // une Subscription sans `startDate` demarre IMMEDIATEMENT.
      // Cf. prochaineEcheance() dans lib/mollie.ts.
      startDate: prochaineEcheance(pricing.interval),
      metadata: {
        tenantId: md.tenantId ?? "anonymous-inscription",
        plan: planRaw,
        billing,
        seats: String(seatsRaw),
      },
    });
    subscriptionId = sub.id;
  } catch (e) {
    return {
      tenantId: null,
      status: "error",
      errorMessage: `subscription_create_failed:${e instanceof Error ? e.message : String(e)}`,
    };
  }

  // FILET. L'abonnement existe deja chez Mollie quand le paiement s'applique
  // (etapes 2 et 3, plus bas). Si rien n'a pu etre applique -- l'ouverture de
  // l'espace est refusee, la base cesse de repondre a ce moment-la --, cet
  // abonnement restait actif sans espace en face et prelevait chaque
  // echeance. Il est arrete : seul le premier paiement reste a regler a la
  // main. Une base deja muette a l'arrivee de la notification n'arrive pas
  // jusqu'ici : ce filet ne la couvre pas.
  let issue: IssuePremierPaiement;
  try {
    issue = await appliquerPremierPaiement(payment, planRaw, subscriptionId);
  } catch (e) {
    issue = {
      tenantId: null,
      status: "error",
      errorMessage: e instanceof Error ? e.message : String(e),
    };
  }
  if (issue.status === "error" && subscriptionId) {
    // Une erreur peut tomber APRES l'ecriture (reponse de la base perdue,
    // etape annexe qui leve) : un abonnement dont la base dit qu'un espace le
    // porte n'est pas arrete. La plateforme est prevenue dans les deux cas.
    const garde = await espaceQuiPorte(subscriptionId);
    if (garde.espace) {
      issue.tenantId = garde.espace;
      issue.abonnement = {
        id: subscriptionId,
        arrete: false,
        espace: garde.espace,
      };
    } else {
      const arret = await arreterAbonnement(payment.customerId, subscriptionId);
      // Sans reponse de la base, on ne sait pas si un espace le porte. On
      // arrete quand meme : un abonnement qui preleve sans espace en face est
      // le pire des deux cas. Le courrier dit que rien n'a pu etre verifie.
      issue.abonnement = garde.verifie
        ? arret
        : { ...arret, espaceNonVerifie: true };
    }
  }
  return issue;
}

/**
 * L'espace qui porte deja cet abonnement, s'il y en a un. Ne leve jamais :
 * c'est le filet. `verifie: false` : la base n'a pas repondu, on ne sait pas.
 */
async function espaceQuiPorte(
  subscriptionId: string,
): Promise<{ espace: string | null; verifie: boolean }> {
  try {
    const espace = await db.tenant.findFirst({
      where: { paymentSubscriptionId: subscriptionId },
      select: { id: true },
    });
    return { espace: espace?.id ?? null, verifie: true };
  } catch {
    return { espace: null, verifie: false };
  }
}

/** Arrete l'abonnement chez Mollie. Ne leve jamais : c'est le filet. */
async function arreterAbonnement(
  customerId: string,
  subscriptionId: string,
): Promise<TentativeArret> {
  try {
    await cancelSubscription(customerId, subscriptionId);
    return { id: subscriptionId, arrete: true };
  } catch (e) {
    return {
      id: subscriptionId,
      arrete: false,
      erreur: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * Ce que le premier paiement change : l'espace existant passe a l'offre
 * payee, ou un espace est ouvert pour l'achat sans compte.
 */
async function appliquerPremierPaiement(
  payment: PaiementAvecClient,
  planRaw: PlanId,
  subscriptionId: string | null,
): Promise<IssuePremierPaiement> {
  const md = payment.metadata;

  // 2. Cas tenant existant : on met juste a jour
  let tenantId =
    md.tenantId && md.tenantId !== "anonymous-inscription" ? md.tenantId : null;
  if (tenantId) {
    await db.tenant.update({
      where: { id: tenantId },
      data: {
        paymentProvider: "mollie",
        paymentCustomerId: payment.customerId,
        paymentSubscriptionId: subscriptionId,
        subscriptionStatus: "active",
        plan: planRaw,
      },
    });
    return { tenantId, status: "applied", errorMessage: null };
  }

  // 3. Cas inscription anonyme : on provisionne tenant + ADMIN + magic link
  const customer = payment.customerId
    ? await getMollieCustomer(payment.customerId)
    : null;
  const email = customer?.email?.trim().toLowerCase();
  const orgName = md.organization ?? customer?.name ?? "Nouvelle entreprise";

  if (!email) {
    return {
      tenantId: null,
      status: "error",
      errorMessage: "customer_email_unresolved",
    };
  }

  const result = await provisionTenantWithAdmin({
    email,
    organizationName: orgName,
    plan: planRaw,
    paymentCustomerId: payment.customerId,
    paymentSubscriptionId: subscriptionId ?? undefined,
    subscriptionStatus: "active",
    source: "mollie-webhook",
    cgvVersion: md.cgvVersion,
  });

  if (!result.ok) {
    return {
      tenantId: null,
      status: "error",
      errorMessage: `provisioning_failed:${result.reason}`,
    };
  }

  tenantId = result.tenantId;

  // Reprise des coordonnees saisies au checkout. AVANT la facturation, qui se
  // declenche plus bas : sans elles, l'emission serait differee alors que le
  // client les a deja fournies.
  //
  // Ne leve jamais (cf. l'en-tete du module) : un probleme ici ne doit pas
  // faire rejouer le provisionnement.
  await reprendreCoordonnees({
    tenantId: result.tenantId,
    paymentCustomerId: payment.customerId,
  });

  if (result.created) {
    // Magic link de bienvenue (non-bloquant si echec : l'admin peut
    // recuperer via /connexion -> magic link manuel).
    try {
      await signIn("nodemailer", {
        email,
        redirect: false,
        redirectTo: "/post-login",
      });
    } catch (e) {
      console.error(
        "[mollie-webhook] welcome magic link failed (non-blocking)",
        e,
      );
    }
  }

  return { tenantId, status: "applied", errorMessage: null };
}

/**
 * Subscription event : Mollie n'envoie un webhook pour subscription qu'en
 * cas d'annulation forcee (3 echecs paiement consecutifs par ex.). On
 * rebascule alors le tenant sur starter.
 */
async function handleSubscriptionEvent(subscriptionId: string) {
  // Pour fetch une subscription Mollie il faut le customerId. On le retrouve
  // via notre BDD (Tenant.paymentSubscriptionId).
  const tenant = await db.tenant.findFirst({
    where: { paymentSubscriptionId: subscriptionId },
    select: { id: true, paymentCustomerId: true },
  });

  if (!tenant || !tenant.paymentCustomerId) {
    return NextResponse.json({ received: true, unknown_subscription: true });
  }

  const sub = await getSubscription(tenant.paymentCustomerId, subscriptionId);
  if (!sub) {
    return NextResponse.json({ received: true, not_found: true });
  }

  const eventKey = `${subscriptionId}_${sub.status}`;
  const existing = await db.billingEvent.findUnique({
    where: { providerEventId: eventKey },
  });
  if (existing) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const newStatus = mollieStatusToSubscription(sub.status);
  await db.tenant.update({
    where: { id: tenant.id },
    data:
      newStatus === "canceled"
        ? {
            subscriptionStatus: "canceled",
            plan: "starter",
            paymentSubscriptionId: null,
            currentPeriodEnd: null,
            seatCount: null,
          }
        : { subscriptionStatus: newStatus },
  });

  await db.billingEvent.create({
    data: {
      provider: "mollie",
      providerEventId: eventKey,
      type: `subscription.${sub.status}`,
      tenantId: tenant.id,
      payload: sub as unknown as object,
      status: "applied",
      errorMessage: null,
      providerCreatedAt: new Date(),
    },
  });

  if (newStatus === "canceled") {
    await auditLog({
      action: AuditActions.BILLING_SUBSCRIPTION_CANCELED,
      actor: { email: "mollie-webhook" },
      tenantId: tenant.id,
      target: { type: "subscription", id: tenant.id, label: subscriptionId },
      message: `Mollie subscription canceled`,
      metadata: { subscriptionId },
    });
  }

  return NextResponse.json({ received: true });
}
