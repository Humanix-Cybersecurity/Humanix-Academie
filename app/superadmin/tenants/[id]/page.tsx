// SPDX-License-Identifier: AGPL-3.0-or-later
// /superadmin/tenants/[id] - fiche detaillee d'un tenant.
// Sert au support / commercial pour diagnostiquer rapidement un client.
import Link from "next/link";
import { notFound } from "next/navigation";
import { computeTenantHealth } from "@/lib/tenant-health";
import { db } from "@/lib/db";
import { getSeatUsage, formatSeatUsage } from "@/lib/seats";
import {
  etatFacturationTenant,
  paiementsAFacturer,
} from "@/lib/facturation/rattrapage";
import { formaterEuros } from "@/lib/facturation/montants";
import { libellePeriode, usageRevendeur } from "@/lib/reseller/facturation";
import { GRILLE_REVENDEUR } from "@/lib/reseller/tarification";
import {
  deactivateTenant,
  reactivateTenant,
  deleteTenant,
  setTenantReseller,
  relancerFacturation,
  facturerRevendeurAction,
  setTenantParentManaged,
  enregistrerCoordonneesPourTenant,
  emettreFacturePourTenant,
  renvoyerNotificationFacture,
} from "./actions";
import {
  enregistrerContratSousTraitance,
  retirerContratSousTraitance,
} from "./contrat-actions";
import { dateParis } from "@/lib/date-paris";
import {
  abonneeEnLigne,
  preuveDuContrat,
} from "@/lib/legal/contrat-sous-traitance";
import { CGV_PREMIERE_VERSION_AVEC_CONTRAT } from "@/lib/legal/versions";
import { exigerSuperAdmin } from "@/lib/acces-console";

export const dynamic = "force-dynamic";

const SIGNAL_BG: Record<string, string> = {
  ok: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-200",
  warn: "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-900/40 text-amber-900 dark:text-amber-200",
  error:
    "bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-900/40 text-rose-900 dark:text-rose-200",
};

export default async function TenantDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    msg?: string;
    error?: string;
    invitation?: string;
    rattache?: string;
    motif?: string;
  }>;
}) {
  await exigerSuperAdmin();
  const { id } = await params;
  const {
    msg,
    error: actionError,
    invitation,
    rattache,
    motif,
  } = await searchParams;
  const health = await computeTenantHealth(id);
  const fact = await etatFacturationTenant(id);
  // Les valeurs deja enregistrees, pour PREREMPLIR le formulaire. Sans elles,
  // revenir ajouter une information imposait de tout retaper -- et le champ
  // `pays`, prerempli a « FR » en dur, aurait silencieusement ramene en France
  // un acheteur canadien, donc applique 20 % de TVA sur une prestation hors
  // champ. L'`upsert` ecrit tous les champs : ce qui n'est pas retape est
  // efface.
  const identiteExistante = await db.identiteFacturation.findUnique({
    where: { tenantId: id },
  });

  // `verifierRemboursements` interroge Mollie paiement par paiement. C'est un
  // appel reseau par ligne, acceptable ici : sans lui, on facturerait a
  // l'aveugle de l'argent peut-etre rendu.
  const [paiements, factures] = await Promise.all([
    paiementsAFacturer(id, { verifierRemboursements: true }),
    db.facture.findMany({
      where: { tenantId: id },
      orderBy: { emiseLe: "desc" },
      take: 20,
    }),
  ]);
  if (!health) notFound();

  // Sieges (quota de plan) -- distinct des compteurs actifs/total ci-dessus.
  // Pour le tenant Communaute, getSeatUsage() retourne Infinity (cf. lib/seats.ts
  // et l'exception slug humanix-community).
  const seatUsage = await getSeatUsage(id);

  // Fetch des champs isActive / disabledAt / disabledBy / disabledReason
  // (pas dans tenant-health pour eviter de toucher la couche analytics).
  const tenantMeta = await db.tenant.findUnique({
    where: { id },
    select: {
      isActive: true,
      disabledAt: true,
      disabledBy: true,
      disabledReason: true,
      paymentSubscriptionId: true,
      subscriptionStatus: true,
      isReseller: true,
      plan: true,
      parentManaged: true,
      parentManagedAt: true,
      parent: { select: { id: true, name: true } },
      // Traces du contrat de sous-traitance (section « Contrat »).
      paymentProvider: true,
      cgvVersion: true,
      cgvAcceptedAt: true,
      dpaSignedAt: true,
      dpaReference: true,
      dpaRecordedAt: true,
      dpaRecordedBy: true,
    },
  });
  // tenant existe forcement (health serait null sinon). On a deja notFound() ci-dessus.
  if (!tenantMeta) notFound();
  // Releve du mois pour un revendeur : ce que la facture contiendrait.
  const usageRev = tenantMeta.isReseller ? await usageRevendeur(id) : null;

  // Liste des admins du tenant pour le support (qui contacter)
  const admins = await db.user.findMany({
    where: {
      tenantId: id,
      role: { in: ["ADMIN", "RSSI", "SUPERADMIN"] },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      emailVerified: true,
      mfaEnabled: true,
      lastLoginAt: true,
      lastSeenAt: true,
    },
  });

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <Link
            href="/superadmin/tenants"
            className="text-xs text-gray-500 hover:text-accent-500"
          >
            ← Tous les tenants
          </Link>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 mt-2">
            {health.tenantName}
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
            <span className="font-mono">{health.tenantSlug}</span> · plan{" "}
            <span className="font-bold">{health.plan}</span> · créé le{" "}
            {health.createdAt.toLocaleDateString("fr-FR")}
          </p>
        </div>
      </header>

      {/* Bandeau signal */}
      <div className={`rounded-2xl border-2 p-4 ${SIGNAL_BG[health.signal]}`}>
        <p className="font-bold flex items-center gap-2">
          {health.signal === "ok" && "✓"}
          {health.signal === "warn" && "⚠"}
          {health.signal === "error" && "✗"}
          {health.signal === "ok" && " Tenant en bonne santé"}
          {health.signal === "warn" && " Points de vigilance"}
          {health.signal === "error" && " Tenant en alerte"}
        </p>
        {health.issues.length > 0 && (
          <ul className="mt-2 text-sm space-y-0.5">
            {health.issues.map((iss, idx) => (
              <li key={idx}>• {iss}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Indicateurs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <Stat
          title="Utilisateurs"
          // Format reformule (mai 2026) : avant "X actifs / Y total" preetait a
          // confusion avec un quota de sieges. Maintenant "(sur Y inscrits)"
          // casse le pattern X/Y. Le vrai quota de sieges est sur la KPI dediee
          // ci-dessous via getSeatUsage().
          value={`${health.activeUsers} actifs (sur ${health.totalUsers} inscrits)`}
        />
        <Stat
          title="Sièges (quota plan)"
          // Pour le tenant Communaute, formatSeatUsage retourne "X sieges utilises
          // (illimite)" car getSeatUsage force max=Infinity (cf. lib/seats.ts).
          // Pour un tenant paye, "X / Y sieges utilises (Z%)".
          value={formatSeatUsage(seatUsage)}
        />
        <Stat title="Administrateurs" value={`${health.adminCount}`} />
        <Stat title="Groupes définis" value={`${health.groupCount}`} />
        <Check label="Au moins 1 admin actif" ok={health.adminActif} />
        <Check label="Email admin vérifié" ok={health.adminVerified} />
        <Check label="2FA admin activée" ok={health.admin2FA} />
        <Check label="Au moins 1 user actif" ok={health.hasUsers} />
        <Check
          label="Au moins 1 progression terminée"
          ok={health.hasProgress}
        />
        <Check
          label="Aucun mismatch de plan"
          ok={health.planMismatches.length === 0}
        />
      </section>

      {/* Administrateurs du tenant */}
      <section>
        <h2 className="font-display font-bold text-primary-500 dark:text-accent-300 mb-3">
          Administrateurs du tenant
        </h2>
        <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <caption className="sr-only">Détails du tenant sélectionné</caption>
            <thead className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2 text-xs">Email / Nom</th>
                <th className="px-4 py-2 text-xs">Rôle</th>
                <th className="px-4 py-2 text-xs">Email vérifié</th>
                <th className="px-4 py-2 text-xs">2FA</th>
                <th className="px-4 py-2 text-xs">Statut</th>
                <th className="px-4 py-2 text-xs">Dernière connexion</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => (
                <tr
                  key={a.id}
                  className="border-b border-gray-100 dark:border-slate-800/60 last:border-0"
                >
                  <td className="px-4 py-2">
                    <p className="font-semibold">
                      {a.name ?? a.email.split("@")[0]}
                    </p>
                    <p className="text-xs text-gray-500">{a.email}</p>
                  </td>
                  <td className="px-4 py-2 text-xs">{a.role}</td>
                  <td className="px-4 py-2">{a.emailVerified ? "✓" : "-"}</td>
                  <td className="px-4 py-2">{a.mfaEnabled ? "✓" : "-"}</td>
                  <td className="px-4 py-2">
                    {a.isActive ? "actif" : "suspendu"}
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-500">
                    {a.lastLoginAt
                      ? a.lastLoginAt.toLocaleDateString("fr-FR")
                      : "-"}
                  </td>
                </tr>
              ))}
              {admins.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-6 italic text-rose-700 dark:text-rose-300"
                  >
                    Aucun administrateur. Le tenant est inutilisable en l'état.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Message flash (toast simple via query param ?msg=) */}
      {msg && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50 dark:bg-emerald-900/15 p-3 text-sm text-emerald-900 dark:text-emerald-200"
        >
          {msg === "deactivated" &&
            "✓ Tenant désactivé. Les utilisateurs ne peuvent plus se connecter."}
          {msg === "reactivated" &&
            "✓ Tenant réactivé. Les utilisateurs peuvent à nouveau se connecter."}
          {msg === "already-disabled" && "ℹ Tenant déjà désactivé."}
          {msg === "already-active" && "ℹ Tenant déjà actif."}
          {msg === "cree" &&
            `✓ Tenant créé. ${
              invitation === "envoyee"
                ? "Le lien de connexion a été envoyé à l'admin."
                : invitation === "echec"
                  ? "⚠ L'envoi du lien de connexion a échoué : renvoyez-le depuis l'onglet Admins."
                  : "Aucun lien envoyé : invitez l'admin depuis l'onglet Admins."
            }${
              rattache === "1"
                ? " Le compte Communauté existant de l'admin a été rattaché, avec sa progression."
                : ""
            }`}
          {msg === "existant" &&
            "ℹ Ce tenant existait déjà, rien n'a été créé."}
          {msg === "reseller-on" &&
            "✓ Statut revendeur activé. Le tenant peut créer des clients en marque blanche (/admin/revendeur)."}
          {msg === "reseller-off" && "✓ Statut revendeur désactivé."}
          {msg === "reseller-noop" && "ℹ Statut revendeur déjà dans cet état."}
          {msg === "delegated-on" &&
            "✓ Gestion déléguée activée : les ADMIN et RSSI de l'espace parent administrent ce tenant."}
          {msg === "delegated-off" && "✓ Gestion déléguée retirée."}
          {msg === "delegated-noop" && "ℹ Gestion déléguée déjà dans cet état."}
          {msg === "revendeur-facturee" &&
            "✓ Facture revendeur émise et notifiée aux admins du tenant. Elle apparaît dans la liste des factures ci-dessous."}
          {msg === "revendeur-deja" &&
            "ℹ La facture de ce mois existe déjà : une seule par revendeur et par mois."}
          {msg === "revendeur-refusee" &&
            `⚠ Facture revendeur refusée : ${
              motif === "identite_facturation_absente"
                ? "coordonnées de facturation absentes, à renseigner dans la section Facturation."
                : (motif ?? "motif inconnu")
            }`}
          {msg === "facturation-relancee" &&
            "✓ Relance envoyée aux ADMIN du tenant : ils peuvent renseigner leurs coordonnées."}
          {msg === "facturation-rien" &&
            "ℹ Aucun paiement encaissé n'attend de facture."}
          {msg === "facturation-prete" &&
            "ℹ Coordonnées déjà renseignées. L'émission se fait depuis /admin/billing, qui affiche les remboursements."}
          {msg === "facture-emise" &&
            "✓ Facture émise. Le client a reçu le lien par courriel."}
          {msg === "facture-refusee" &&
            "⚠ Émission refusée. Coordonnées absentes, ou paiement déjà facturé. Voir le journal d'audit."}
          {msg === "facture-introuvable" &&
            "⚠ Paiement ou facture introuvable pour ce tenant."}
          {msg === "notification-renvoyee" &&
            "✓ Lien de la facture renvoyé aux ADMIN du tenant."}
          {msg === "notification-echec" &&
            "⚠ Renvoi impossible (messagerie non configurée, ou aucun ADMIN actif)."}
          {msg === "coordonnees-saisies" &&
            "✓ Coordonnées enregistrées pour ce tenant. La fiche indique qu'elles viennent de Humanix, pas du client."}
          {msg === "contrat-enregistre" &&
            "✓ Contrat de sous-traitance noté. L'export de conformité le lit dès maintenant."}
          {msg === "contrat-retire" &&
            "✓ Note du contrat de sous-traitance retirée."}
          {msg === "contrat-absent" &&
            "ℹ Aucun contrat de sous-traitance n'était noté pour ce tenant."}
          {msg === "facturation-echec" &&
            "⚠ Relance non envoyée (messagerie non configurée, ou aucun ADMIN actif). Voir le journal d'audit."}
        </div>
      )}

      {/* Banner d'erreur (toast rose via query param ?error=). Affiche le
          message remonte par les server actions deactivateTenant /
          reactivateTenant / deleteTenant. Plus fiable que throw + error
          boundary (les throws dans Server Actions pouvaient afficher un
          404 cryptique cf. bug Florian 2026-05-23). */}
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border-2 border-rose-200 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-900/15 p-4 text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2"
        >
          <span aria-hidden="true" className="text-lg">
            ⚠️
          </span>
          <div className="flex-1">
            <p className="font-bold mb-1">Action refusée</p>
            <p>{actionError}</p>
          </div>
        </div>
      )}

      {/* === ACCES USERS (avec masquage RGPD) === */}
      <section
        aria-labelledby="users-title"
        className="rounded-2xl border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
      >
        <h2
          id="users-title"
          className="font-display font-bold text-primary-500 dark:text-accent-300 mb-2"
        >
          👥 Tous les utilisateurs du tenant
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          Voir la liste complète ({health.totalUsers} utilisateurs) avec emails
          et noms <strong>masqués RGPD</strong>. Accès tracé dans le journal
          d&apos;audit.
        </p>
        <Link
          href={`/superadmin/tenants/${id}/users`}
          className="btn-secondary text-sm"
        >
          Consulter la liste →
        </Link>
      </section>

      {/* === GESTION DES ADMINS (multi-tenant membership) === */}
      <section
        aria-labelledby="admins-title"
        className="rounded-2xl border border-accent-200 dark:border-accent-900/40 bg-accent-50/40 dark:bg-accent-950/20 p-5"
      >
        <h2
          id="admins-title"
          className="font-display font-bold text-primary-500 dark:text-accent-300 mb-2"
        >
          ⚙️ Gestion des admins du tenant
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          Inviter de nouveaux admins natifs, accorder des memberships externes
          (accès admin cross-tenant pour des SUPERADMIN), ou retirer des droits
          existants. Chaque action est tracée dans le journal d&apos;audit.
        </p>
        <Link
          href={`/superadmin/tenants/${id}/admins`}
          className="btn-primary text-sm"
        >
          Gérer les admins →
        </Link>
      </section>

      {/* === GESTION DELEGUEE PAR LE PARENT (revendeur ou siege) === */}
      {tenantMeta.parent && (
        <section
          aria-labelledby="delegated-title"
          className="rounded-2xl border border-sky-200 dark:border-sky-900/40 bg-sky-50/40 dark:bg-sky-950/20 p-5"
        >
          <h2
            id="delegated-title"
            className="font-display font-bold text-sky-900 dark:text-sky-200 mb-2"
          >
            🤝 Gestion déléguée par l&apos;espace parent
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
            Espace enfant de <strong>{tenantMeta.parent.name}</strong>. Activée,
            la gestion déléguée donne aux ADMIN et RSSI du parent leur rôle dans
            cet espace (personnes, groupes, modules), par son sous-domaine. Le
            parent la pose et la retire lui-même ; Humanix peut la retirer ici,
            par exemple à la demande du client.
          </p>
          <p className="text-sm mb-4">
            État actuel :{" "}
            {tenantMeta.parentManaged ? (
              <span className="font-bold text-sky-800 dark:text-sky-200">
                déléguée
                {tenantMeta.parentManagedAt &&
                  ` depuis le ${tenantMeta.parentManagedAt.toLocaleDateString("fr-FR")}`}
              </span>
            ) : (
              <span className="font-bold text-gray-500">autonome</span>
            )}
          </p>
          <form action={setTenantParentManaged}>
            <input type="hidden" name="tenantId" value={id} />
            <input
              type="hidden"
              name="enable"
              value={tenantMeta.parentManaged ? "false" : "true"}
            />
            <button type="submit" className="btn-secondary text-sm">
              {tenantMeta.parentManaged
                ? "Retirer la gestion déléguée"
                : "Activer la gestion déléguée"}
            </button>
          </form>
        </section>
      )}

      {/* === CONTRAT DE SOUS-TRAITANCE (DPA) ===
          L'export de conformite ne tient ce contrat pour prouve que s'il en
          existe une trace (lib/conformite/preuves.ts) : des CGV acceptees en
          ligne dans une version qui l'emporte, ou une signature notee ici.
          Enterprise, revendeurs et commandes d'avant cette version : le
          contrat est signe a part, la piece reste chez Humanix. */}
      <section
        id="contrat"
        aria-labelledby="contrat-title"
        className="scroll-mt-8 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5"
      >
        <h2
          id="contrat-title"
          className="font-display font-bold text-primary-500 dark:text-accent-300 mb-2"
        >
          📝 Contrat de sous-traitance (DPA)
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
          L&apos;export de conformité ne tient ce contrat pour prouvé que
          s&apos;il en existe une trace : des CGV acceptées en ligne en version{" "}
          {CGV_PREMIERE_VERSION_AVEC_CONTRAT} ou suivante, ou une signature
          notée ici. Pour un contrat Enterprise, un revendeur ou une commande
          antérieure à cette version, le contrat est signé à part : note sa date
          et où la pièce est conservée.
        </p>
        <ul className="text-sm space-y-1 mb-4">
          <li>
            CGV en ligne :{" "}
            <strong>
              {tenantMeta.cgvAcceptedAt
                ? `version ${tenantMeta.cgvVersion ?? "non enregistrée"}, le ${dateParis(tenantMeta.cgvAcceptedAt)}`
                : "aucune acceptation enregistrée"}
            </strong>
            {abonneeEnLigne(tenantMeta)
              ? " (abonnement en ligne : le compte ADMIN peut accepter depuis /admin/billing)"
              : " (pas d'abonnement en ligne : rien à accepter en ligne)"}
          </li>
          <li>
            Contrat signé :{" "}
            <strong>
              {tenantMeta.dpaSignedAt
                ? `le ${dateParis(tenantMeta.dpaSignedAt)}, référence : ${tenantMeta.dpaReference ?? "aucune"}`
                : "aucune signature notée"}
            </strong>
            {tenantMeta.dpaRecordedAt &&
              ` (noté par ${tenantMeta.dpaRecordedBy ?? "inconnu"} le ${dateParis(tenantMeta.dpaRecordedAt)})`}
          </li>
          <li>
            Ce que lit l&apos;export :{" "}
            <strong>
              {preuveDuContrat(tenantMeta)
                ? "contrat prouvé"
                : "aucune preuve, contrôles « non évalué »"}
            </strong>
          </li>
        </ul>
        <form
          action={enregistrerContratSousTraitance}
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="tenantId" value={id} />
          <label className="text-sm">
            <span className="block font-medium mb-1">Date de signature</span>
            <input
              type="date"
              name="date"
              required
              max={new Date().toISOString().slice(0, 10)}
              defaultValue={
                tenantMeta.dpaSignedAt
                  ? tenantMeta.dpaSignedAt.toISOString().slice(0, 10)
                  : ""
              }
              className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
            />
          </label>
          <label className="text-sm flex-1 min-w-64">
            <span className="block font-medium mb-1">
              Référence (où la pièce signée est conservée, ou son numéro)
            </span>
            <input
              type="text"
              name="reference"
              required
              maxLength={200}
              defaultValue={tenantMeta.dpaReference ?? ""}
              className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
            />
          </label>
          <button type="submit" className="btn-secondary text-sm">
            {tenantMeta.dpaSignedAt ? "Corriger la note" : "Noter le contrat"}
          </button>
        </form>
        {tenantMeta.dpaSignedAt && (
          <form action={retirerContratSousTraitance} className="mt-3">
            <input type="hidden" name="tenantId" value={id} />
            <button
              type="submit"
              className="text-sm underline text-gray-600 dark:text-gray-300"
            >
              Retirer cette note
            </button>
          </form>
        )}
      </section>

      {/* === STATUT REVENDEUR (marque blanche multi-clients) === */}
      <section
        aria-labelledby="reseller-title"
        className="rounded-2xl border border-indigo-200 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/20 p-5"
      >
        <h2
          id="reseller-title"
          className="font-display font-bold text-indigo-900 dark:text-indigo-200 mb-2"
        >
          🏷️ Statut revendeur (marque blanche)
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
          Un revendeur peut créer et gérer des tenants <strong>clients</strong>{" "}
          enfants en marque blanche depuis <code>/admin/revendeur</code>. Son
          entitlement white-label couvre ses clients (un client sur un plan
          inférieur peut quand même avoir sa propre marque, posée par le
          revendeur).
        </p>
        <p className="text-sm mb-4">
          État actuel :{" "}
          {tenantMeta?.isReseller ? (
            <span className="font-bold text-indigo-700 dark:text-indigo-300">
              REVENDEUR activé
            </span>
          ) : (
            <span className="font-bold text-gray-500">
              standard (non revendeur)
            </span>
          )}
          {tenantMeta?.isReseller &&
            tenantMeta.plan !== "enterprise" &&
            tenantMeta.plan !== "ENTERPRISE" && (
              <span className="block mt-2 text-amber-700 dark:text-amber-300">
                ⚠ Plan actuel «&nbsp;{tenantMeta.plan}&nbsp;» sans white-label :
                le portail revendeur restera inactif côté client tant que le
                plan n&apos;est pas Enterprise.
              </span>
            )}
        </p>
        <form action={setTenantReseller}>
          <input type="hidden" name="tenantId" value={id} />
          <input
            type="hidden"
            name="enable"
            value={tenantMeta?.isReseller ? "false" : "true"}
          />
          <button type="submit" className="btn-secondary text-sm">
            {tenantMeta?.isReseller
              ? "Retirer le statut revendeur"
              : "Activer le statut revendeur"}
          </button>
        </form>
      </section>

      {/* === FACTURATION REVENDEUR (licence + tranches) === */}
      {usageRev && (
        <section
          aria-labelledby="facturation-revendeur-title"
          className="rounded-2xl border border-indigo-200 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/20 p-5"
        >
          <h2
            id="facturation-revendeur-title"
            className="font-display font-bold text-indigo-900 dark:text-indigo-200 mb-2"
          >
            💶 Facturation revendeur · {libellePeriode(usageRev.periode)}
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
            Licence mensuelle, puis les utilisateurs actifs cumulés des espaces
            clients par tranches progressives, avec un plancher de{" "}
            {GRILLE_REVENDEUR.minimumUtilisateursParEspace} par espace. Une
            facture par mois, émise par le moteur commun (numérotation,
            Factur-X), notifiée aux admins du revendeur. Grille dans{" "}
            <code>lib/reseller/tarification.ts</code>.
          </p>
          {usageRev.calcul.espaces.length === 0 ? (
            <p className="text-sm text-gray-500 mb-3">
              Aucun espace client actif : seule la licence sera facturée.
            </p>
          ) : (
            <table className="w-full text-sm mb-4">
              <thead className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-slate-800">
                <tr>
                  <th className="py-1 font-medium">Espace client</th>
                  <th className="py-1 font-medium text-right">Actifs</th>
                  <th className="py-1 font-medium text-right">Facturés</th>
                </tr>
              </thead>
              <tbody>
                {usageRev.calcul.espaces.map((e) => (
                  <tr
                    key={e.nom}
                    className="border-b border-gray-100 dark:border-slate-800/60"
                  >
                    <td className="py-1">{e.nom}</td>
                    <td className="py-1 text-right tabular-nums">
                      {e.utilisateursActifs}
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {e.utilisateursFactures}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <table className="w-full text-sm mb-4">
            <tbody>
              {usageRev.calcul.lignes.map((l) => (
                <tr
                  key={l.designation}
                  className="border-b border-gray-100 dark:border-slate-800/60"
                >
                  <td className="py-1">{l.designation}</td>
                  <td className="py-1 text-right tabular-nums">
                    {l.quantite} × {formaterEuros(l.prixUnitaireHtCentimes)}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {formaterEuros(l.totalHtCentimes)}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2" colSpan={2}>
                  Total HT du mois
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formaterEuros(usageRev.calcul.totalHtCentimes)}
                </td>
              </tr>
            </tbody>
          </table>
          {!identiteExistante && (
            <p className="text-sm text-amber-700 dark:text-amber-300 mb-3">
              ⚠ Coordonnées de facturation absentes : à renseigner dans la
              section Facturation avant d&apos;émettre.
            </p>
          )}
          <form action={facturerRevendeurAction}>
            <input type="hidden" name="tenantId" value={id} />
            <input type="hidden" name="annee" value={usageRev.periode.annee} />
            <input type="hidden" name="mois" value={usageRev.periode.mois} />
            <button
              type="submit"
              className="btn-primary text-sm"
              disabled={!identiteExistante}
            >
              Émettre la facture de {libellePeriode(usageRev.periode)}
            </button>
          </form>
        </section>
      )}

      {/* === FACTURATION : relance des coordonnees === */}
      <section
        aria-labelledby="facturation-title"
        className="rounded-2xl border border-gray-200 dark:border-slate-700 p-5"
      >
        <h2
          id="facturation-title"
          className="font-display font-bold text-primary-500 dark:text-accent-300 mb-2"
        >
          🧾 Facturation
        </h2>
        <dl className="mb-3 grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className="text-gray-500 dark:text-gray-400">
              Paiements en attente
            </dt>
            <dd className="font-bold text-gray-800 dark:text-gray-100">
              {fact.paiementsEnAttente === 0
                ? "aucun"
                : `${fact.paiementsEnAttente} (${formaterEuros(fact.totalTtcCentimes)})`}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-gray-500 dark:text-gray-400">Coordonnées</dt>
            <dd className="font-bold text-gray-800 dark:text-gray-100">
              {fact.coordonneesPresentes
                ? fact.coordonneesSaisiePar
                  ? `renseignées par Humanix (${fact.coordonneesSaisiePar})`
                  : "renseignées par le client"
                : "absentes"}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-gray-500 dark:text-gray-400">
              Factures émises
            </dt>
            <dd className="font-bold text-gray-800 dark:text-gray-100">
              {fact.facturesEmises}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-gray-500 dark:text-gray-400">
              Relances parties
            </dt>
            <dd className="font-bold text-gray-800 dark:text-gray-100">
              {fact.derniereRelance === null ? (
                "aucune"
              ) : (
                <>
                  {fact.nombreRelances}, la dernière le{" "}
                  {new Intl.DateTimeFormat("fr-FR", {
                    dateStyle: "short",
                    timeStyle: "short",
                    timeZone: "Europe/Paris",
                  }).format(fact.derniereRelance.le)}
                  {fact.derniereRelance.destinataires !== null &&
                    ` à ${fact.derniereRelance.destinataires} destinataire${
                      fact.derniereRelance.destinataires > 1 ? "s" : ""
                    }`}
                </>
              )}
            </dd>
          </div>
        </dl>

        <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
          Envoie aux ADMIN du tenant le message qui leur demande leur
          dénomination et leur adresse. Sans elles, aucune facture ne peut être
          émise pour les paiements déjà encaissés.
          <span className="block mt-2 text-gray-500 dark:text-gray-400">
            Cette action <strong>n&apos;émet aucune facture</strong> : un
            paiement encaissé a pu être remboursé depuis, et l&apos;émission se
            décide sur <code>/admin/billing</code>, seule page qui affiche
            l&apos;état des remboursements.
          </span>
        </p>
        <form action={relancerFacturation}>
          <input type="hidden" name="tenantId" value={id} />
          <button type="submit" className="btn-secondary text-sm">
            Relancer les coordonnées de facturation
          </button>
        </form>

        {/* Paiements encaisses qui attendent leur facture */}
        {paiements.length > 0 && (
          <div className="mt-5">
            <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200">
              Paiements en attente de facture
            </h3>
            {!fact.coordonneesPresentes && (
              <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200">
                Sans coordonnées, aucune facture ne peut être émise.
                Renseignez-les ci-dessous ou relancez le client.
              </p>
            )}
            <ul className="mt-3 space-y-2">
              {paiements.map((p) => {
                const rendu =
                  p.rembourseCentimes !== null && p.rembourseCentimes > 0;
                const rembourseTout =
                  p.rembourseCentimes !== null &&
                  p.rembourseCentimes >= p.montantTtcCentimes;
                return (
                  <li
                    key={p.ref}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-slate-700"
                  >
                    <span className="font-bold text-gray-800 dark:text-gray-100">
                      {formaterEuros(p.montantTtcCentimes)}
                    </span>
                    <span className="text-gray-500 dark:text-gray-400">
                      {new Intl.DateTimeFormat("fr-FR", {
                        dateStyle: "short",
                        timeZone: "Europe/Paris",
                      }).format(p.encaisseLe)}
                    </span>
                    <code className="text-xs text-gray-400">{p.ref}</code>
                    {p.rembourseCentimes === null ? (
                      <span className="text-amber-700 dark:text-amber-300">
                        remboursement inconnu (Mollie injoignable)
                      </span>
                    ) : rendu ? (
                      <span className="font-bold text-rose-700 dark:text-rose-300">
                        {rembourseTout
                          ? "REMBOURSÉ"
                          : "partiellement remboursé"}{" "}
                        ({formaterEuros(p.rembourseCentimes)})
                      </span>
                    ) : null}
                    <form action={emettreFacturePourTenant} className="ml-auto">
                      <input type="hidden" name="tenantId" value={id} />
                      <input type="hidden" name="paiementRef" value={p.ref} />
                      <button
                        type="submit"
                        className="btn-secondary text-sm"
                        disabled={!fact.coordonneesPresentes}
                      >
                        Émettre la facture
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              Un paiement remboursé ne se facture pas : la facture porterait sur
              de l&apos;argent rendu, et il faudrait l&apos;annuler par un
              avoir.
            </p>
          </div>
        )}

        {/* Factures deja emises */}
        {factures.length > 0 && (
          <div className="mt-5">
            <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200">
              Factures émises
            </h3>
            <ul className="mt-3 space-y-2">
              {factures.map((f) => (
                <li
                  key={f.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-slate-700"
                >
                  <span className="font-bold text-primary-500 dark:text-accent-300">
                    {f.numero}
                  </span>
                  <span className="text-gray-500 dark:text-gray-400">
                    {new Intl.DateTimeFormat("fr-FR", {
                      dateStyle: "short",
                      timeZone: "Europe/Paris",
                    }).format(f.emiseLe)}
                  </span>
                  <span className="font-bold text-gray-800 dark:text-gray-100">
                    {formaterEuros(f.totalTtcCentimes)}
                  </span>
                  <a
                    href={`/api/factures/${f.id}`}
                    className="underline hover:no-underline"
                  >
                    PDF
                  </a>
                  <a
                    href={`/api/factures/${f.id}/facturx`}
                    className="underline hover:no-underline"
                  >
                    Factur-X
                  </a>
                  <form
                    action={renvoyerNotificationFacture}
                    className="ml-auto"
                  >
                    <input type="hidden" name="tenantId" value={id} />
                    <input type="hidden" name="factureId" value={f.id} />
                    <button type="submit" className="btn-secondary text-sm">
                      Renvoyer le lien au client
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className="mt-5 rounded-xl border border-gray-200 p-4 dark:border-slate-700">
          <summary className="cursor-pointer text-sm font-bold text-gray-700 dark:text-gray-200">
            {identiteExistante
              ? "Modifier les coordonnées de facturation"
              : "Saisir les coordonnées à la place du client"}
          </summary>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            À n&apos;utiliser que pour <strong>transcrire</strong> des
            coordonnées obtenues autrement : téléphone, contrat, courriel. Ne
            devinez rien : une adresse fausse rend la facture non conforme.
            L&apos;origine est enregistrée, et la fiche indiquera que la saisie
            vient de Humanix et non du client.
          </p>
          <form
            action={enregistrerCoordonneesPourTenant}
            className="mt-4 space-y-3"
          >
            <input type="hidden" name="tenantId" value={id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Dénomination sociale *
                <input
                  name="raisonSociale"
                  defaultValue={identiteExistante?.raisonSociale ?? ""}
                  required
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Adresse *
                <input
                  name="adresse"
                  defaultValue={identiteExistante?.adresse ?? ""}
                  required
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Code postal *
                <input
                  name="codePostal"
                  defaultValue={identiteExistante?.codePostal ?? ""}
                  required
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Ville *
                <input
                  name="ville"
                  defaultValue={identiteExistante?.ville ?? ""}
                  required
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Province / État / Région
                <input
                  name="province"
                  defaultValue={identiteExistante?.province ?? ""}
                  maxLength={100}
                  placeholder="Québec, Ontario…"
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Pays (code à 2 lettres)
                <input
                  name="pays"
                  defaultValue={identiteExistante?.pays ?? "FR"}
                  maxLength={2}
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                SIREN
                <input
                  name="siren"
                  defaultValue={identiteExistante?.siren ?? ""}
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                TVA intracommunautaire
                <input
                  name="tvaIntra"
                  defaultValue={identiteExistante?.tvaIntra ?? ""}
                  placeholder="FR80103901799"
                  className="input mt-1 w-full"
                />
              </label>
              <label className="text-sm">
                Origine de l&apos;information *
                <input
                  name="origine"
                  required
                  /* Volontairement PAS prerempli : l'origine de cette
                     saisie-ci n'est pas celle de la precedente. */
                  placeholder="ex. appel du 30/08 avec M. X"
                  className="input mt-1 w-full"
                />
              </label>
            </div>
            <button type="submit" className="btn-secondary text-sm">
              Enregistrer ces coordonnées
            </button>
          </form>
        </details>
      </section>

      {/* === DESACTIVATION / REACTIVATION === */}
      {tenantMeta?.isActive ? (
        <section
          aria-labelledby="disable-title"
          className="rounded-2xl border-2 border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-900/15 p-5"
        >
          <h2
            id="disable-title"
            className="font-display font-bold text-amber-900 dark:text-amber-200 mb-2"
          >
            ⏸ Désactiver le tenant
          </h2>
          <p className="text-sm text-amber-800 dark:text-amber-300 mb-4">
            Bloque les connexions de tous les utilisateurs de ce tenant.{" "}
            <strong>Réversible</strong> - données conservées en BDD. À utiliser
            pour suspendre temporairement (impayé, abus, demande client).
          </p>
          <form action={deactivateTenant} className="space-y-3">
            <input type="hidden" name="tenantId" value={id} />
            <div>
              <label
                htmlFor="disable-reason"
                className="block text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200 mb-1"
              >
                Motif (obligatoire - pour audit)
              </label>
              <input
                id="disable-reason"
                name="reason"
                type="text"
                required
                maxLength={500}
                placeholder="Ex : impayé 30j, demande client, suspicion d'abus..."
                className="block w-full rounded-xl border-2 border-amber-200 dark:border-amber-700 bg-white dark:bg-slate-900 p-2 text-sm focus:border-accent-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition"
            >
              Désactiver le tenant
            </button>
          </form>
        </section>
      ) : (
        <section
          aria-labelledby="reactivate-title"
          className="rounded-2xl border-2 border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-900/15 p-5"
        >
          <h2
            id="reactivate-title"
            className="font-display font-bold text-emerald-900 dark:text-emerald-200 mb-2"
          >
            ▶ Tenant désactivé · Réactiver
          </h2>
          <div className="text-sm text-emerald-800 dark:text-emerald-300 mb-4 space-y-1">
            <p>
              <strong>Désactivé le :</strong>{" "}
              {tenantMeta.disabledAt
                ? new Date(tenantMeta.disabledAt).toLocaleString("fr-FR")
                : "n/a"}
            </p>
            <p>
              <strong>Par :</strong> {tenantMeta.disabledBy ?? "n/a"}
            </p>
            <p>
              <strong>Motif :</strong> {tenantMeta.disabledReason ?? "n/a"}
            </p>
          </div>
          <form action={reactivateTenant}>
            <input type="hidden" name="tenantId" value={id} />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition"
            >
              Réactiver le tenant
            </button>
          </form>
        </section>
      )}

      {/* === DANGER ZONE : SUPPRESSION === */}
      <section
        aria-labelledby="delete-title"
        className="rounded-2xl border-2 border-rose-300 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-900/15 p-5"
      >
        <h2
          id="delete-title"
          className="font-display font-bold text-rose-900 dark:text-rose-200 mb-2"
        >
          ⚠ Danger zone · Supprimer le tenant
        </h2>
        <p className="text-sm text-rose-800 dark:text-rose-300 mb-3">
          <strong>Action irréversible</strong> - supprime le tenant et{" "}
          <strong>toutes</strong> ses données (utilisateurs, progressions,
          événements, groupes, audit logs liés). Conforme RGPD art. 17.
        </p>
        {tenantMeta?.paymentSubscriptionId &&
        tenantMeta?.subscriptionStatus === "active" ? (
          <p className="text-sm bg-rose-100 dark:bg-rose-950/40 rounded-lg p-3 text-rose-900 dark:text-rose-200">
            ⛔ Abonnement Mollie actif détecté. Résilie d&apos;abord la
            subscription via la console Mollie ou /admin/billing avant de
            pouvoir supprimer ce tenant.
          </p>
        ) : (
          <form action={deleteTenant} className="space-y-3">
            <input type="hidden" name="tenantId" value={id} />
            <div>
              <label
                htmlFor="confirm-name"
                className="block text-xs font-bold uppercase tracking-wider text-rose-900 dark:text-rose-200 mb-1"
              >
                Pour confirmer, retape exactement :{" "}
                <span className="font-mono text-sm bg-rose-100 dark:bg-rose-950/40 px-2 py-0.5 rounded">
                  {health.tenantName}
                </span>
              </label>
              <input
                id="confirm-name"
                name="confirmName"
                type="text"
                required
                autoComplete="off"
                className="block w-full rounded-xl border-2 border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 p-2 text-sm font-mono focus:border-rose-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold transition"
            >
              Supprimer définitivement
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

function Stat({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-[10px] uppercase tracking-widest text-gray-500 font-bold">
        {title}
      </p>
      <p className="text-xl font-extrabold mt-1">{value}</p>
    </div>
  );
}

function Check({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div
      className={`rounded-xl border p-4 flex items-center gap-3 ${
        ok
          ? "border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/60 dark:bg-emerald-900/15"
          : "border-rose-200 dark:border-rose-900/40 bg-rose-50/60 dark:bg-rose-900/15"
      }`}
    >
      <span className="text-2xl">{ok ? "✓" : "✗"}</span>
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
