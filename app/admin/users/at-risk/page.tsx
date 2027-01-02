// SPDX-License-Identifier: AGPL-3.0-or-later
//
// /admin/users/at-risk
//
// Page RSSI : liste les collaborateurs a accompagner (riskScore bas et/ou
// inactifs) pour permettre une action ciblee :
//   - Export CSV (rapport COMEX, suivi DPO)
//   - Envoi rappel email a une selection
//
// Filtres en query string (?threshold=40&days=60) pour permettre les
// liens partages ("envoie-moi le rapport des < 30 et inactifs > 90j")
// et les bookmarks RSSI.
//
// Auth gate : ADMIN, RSSI, MANAGER (read-only), SUPERADMIN

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { listAtRiskUsers } from "@/lib/admin/at-risk-users";
import { listRepeatOffenders } from "@/lib/phishing/repeat-offenders";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import AtRiskUsersTable from "@/components/admin/AtRiskUsersTable";
import RepeatOffendersPanel from "@/components/admin/RepeatOffendersPanel";
import EmptyState from "@/components/admin/EmptyState";
import { exigerAdministration } from "@/lib/acces-console";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  threshold?: string;
  days?: string;
  msg?: string;
  error?: string;
}>;

export default async function AdminUsersAtRiskPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await exigerAdministration();
  const session = await auth();
  if (!session?.user) redirect("/connexion");
  const role = session.user.role;
  if (
    role !== "ADMIN" &&
    role !== "RSSI" &&
    role !== "MANAGER" &&
    role !== "SUPERADMIN"
  ) {
    redirect("/admin");
  }
  const tenantId = await getCurrentTenantId();

  const params = await searchParams;
  const threshold = params.threshold ? parseInt(params.threshold, 10) : 40;
  const days = params.days ? parseInt(params.days, 10) : 60;

  const [{ users, filters, totals }, { offenders, minFails }] =
    await Promise.all([
      listAtRiskUsers(tenantId, { threshold, daysInactive: days }),
      listRepeatOffenders(tenantId),
    ]);

  // MANAGER : lecture seule (pas de bouton d'envoi rappel)
  const canAct = role === "ADMIN" || role === "RSSI" || role === "SUPERADMIN";

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Collaborateurs à accompagner"
        description="Liste actionnable des collaborateurs dont la sensibilisation est à renforcer (score bas et/ou inactivité). Jamais un outil d'évaluation : le lundi matin du RSSI, pas celui des RH."
        icon="⚠️"
      />

      {params.msg === "remediation-assigned" && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50 dark:bg-emerald-900/15 p-3 text-sm text-emerald-900 dark:text-emerald-200"
        >
          ✓ Module anti-phishing assigné. Le collaborateur le verra dans son
          parcours.
        </div>
      )}
      {(params.msg === "remediation-failed" || params.error) && (
        <div
          role="alert"
          className="rounded-xl border-2 border-rose-200 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-900/15 p-3 text-sm text-rose-900 dark:text-rose-200"
        >
          ⚠ L&apos;action n&apos;a pas pu aboutir. Réessayez.
        </div>
      )}

      <RepeatOffendersPanel
        offenders={offenders}
        minFails={minFails}
        canAct={canAct}
      />

      {users.length === 0 ? (
        <EmptyState
          icon="✅"
          title="Personne n'est en zone rouge"
          description={`Avec les seuils actuels (riskScore < ${filters.threshold}, inactif > ${filters.daysInactive}j), aucun collaborateur n'est signalé. Ajuste les filtres si tu veux voir plus de monde.`}
        />
      ) : (
        <AtRiskUsersTable
          initialUsers={users}
          totals={totals}
          filters={filters}
          canAct={canAct}
        />
      )}
    </div>
  );
}
