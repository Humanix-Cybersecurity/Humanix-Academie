// SPDX-License-Identifier: AGPL-3.0-or-later
// Calcul des metriques GRC pour un tenant donne.
// Centralise les requetes Prisma pour eviter de les dupliquer dans l'endpoint
// /api/v1/evidence-export et dans la page /integrations/ciso-assistant (preview).

import {
  chargerAuthentificationForte,
  type SuiviAuthentificationForte,
} from "@/lib/conformite/authentification-forte";
import {
  chargerSuiviSaisons,
  mesurerSaison,
  type SuiviSaison,
} from "@/lib/conformite/saison-prescrite";
import { progressionsComptees } from "@/lib/conformite/score-global";
import { db } from "@/lib/db";
import {
  estIndicateurDeSaison,
  FRAMEWORKS,
  type ArtifactSource,
} from "@/lib/mapping-grc";

/** Saisons qu'une mesure du mapping juge a part (cf. estIndicateurDeSaison). */
const SAISONS_JUGEES = [
  ...new Set(
    Object.values(FRAMEWORKS).flatMap((f) =>
      f.controls.flatMap((c) =>
        c.artifacts.flatMap((a) =>
          estIndicateurDeSaison(a) ? [String(a.filter?.saison)] : [],
        ),
      ),
    ),
  ),
];

export type GrcMetrics = {
  tenantScore: number; // 0-1, score de maturite cyber humaine
  completionRate: number; // 0-1, taux de completion sensibilisation
  phishingReportRate: number; // 0-1, taux de signalement phishing
  totalUsers: number; // comptes d'apprenant actifs
  activeUsers: number; // parmi eux, ceux qui ont termine au moins un episode
  totalEpisodes: number;
  completedEpisodes: number;
  certificatesCount: number;
  // Modules marketplace deployes. Donnes dans l'export brut, mais aucun
  // controle ne s'en sert : un module deploye n'a pas forcement ete suivi.
  marketplaceModulesActive: number;
  // Map slug -> 0/1
  modulesBySlug: Record<string, number>;
  // Map category -> count
  modulesByCategory: Record<string, number>;
  // Map slug -> completion de la saison, par les personnes a qui elle est
  // prescrite et par toute l'organisation. Seulement les saisons qu'une mesure
  // juge a part, et qui sont au catalogue de l'organisation
  // (cf. lib/conformite/saison-prescrite.ts).
  prescribedSeasons: Record<string, SuiviSaison>;
  strongAuth: SuiviAuthentificationForte;
};

/**
 * Calcule en une seule passe l'ensemble des metriques GRC d'un tenant.
 * Optimise : les requetes Prisma partent en parallele.
 */
export async function computeGrcMetrics(tenantId: string): Promise<GrcMetrics> {
  const [users, saisons, allProgress, customSaisons, prescribedSeasons] =
    await Promise.all([
      db.user.findMany({
        where: { tenantId, isActive: true, role: "LEARNER" },
        select: { id: true, role: true },
      }),
      db.saison.findMany({
        where: {
          isPublished: true,
          OR: [{ tenantId: null }, { tenantId }],
        },
        include: { episodes: { select: { id: true } } },
      }),
      db.progress.findMany({
        where: { tenantId },
        select: {
          userId: true,
          episodeId: true,
          status: true,
          quizScorePct: true,
        },
      }),
      db.saison.findMany({
        where: { tenantId, sourceModuleId: { not: null } },
        select: { sourceModuleId: true },
      }),
      chargerSuiviSaisons(tenantId, SAISONS_JUGEES),
    ]);

  const totalUsers = users.length;
  const totalEpisodes = saisons.reduce(
    (s: number, sa: { episodes: { id: string }[] }) => s + sa.episodes.length,
    0,
  );
  // UNE SEULE POPULATION, ET SEULEMENT CE QUI EST TERMINE.
  //
  // Ces metriques decident du statut d'un controle dans l'export de preuves :
  // elles ne doivent jamais surcoter (cf. lib/mapping-grc.ts). Deux choses
  // les gonflaient :
  //   - les progressions de TOUS les comptes etaient rapportees aux seuls
  //     comptes d'apprenant actifs : un compte d'administration qui
  //     parcourait les modules faisait passer un controle de « partiel » a
  //     « conforme » ;
  //   - un compte etait dit actif des qu'il avait une progression, meme
  //     NOT_STARTED. Or l'arrivee d'une personne cree ces lignes pour les
  //     parcours obligatoires : tout le monde etait « actif » sans avoir rien
  //     fait, et le score partait de 0,4.
  // On ne garde donc que les episodes TERMINES, par un siege, parmi ceux du
  // catalogue compte. C'est la regle de lib/conformite/score-global.ts.
  const completed = progressionsComptees(
    allProgress.filter((p: { status: string }) => p.status === "COMPLETED"),
    users.map((u: { id: string }) => u.id),
    saisons.flatMap((sa: { episodes: { id: string }[] }) =>
      sa.episodes.map((e) => e.id),
    ),
  );
  const seenAtLeastOne = new Set(
    completed.map((p: { userId: string }) => p.userId),
  ).size;
  const activationRate = totalUsers === 0 ? 0 : seenAtLeastOne / totalUsers;
  const completionRate =
    totalUsers === 0 || totalEpisodes === 0
      ? 0
      : completed.length / (totalUsers * totalEpisodes);

  // Score tenant : 40% activation + 60% completion ponderes par scores quiz
  const avgQuizScore =
    completed.length === 0
      ? 0
      : completed.reduce(
          (s: number, p: { quizScorePct: number | null }) =>
            s + (p.quizScorePct ?? 70),
          0,
        ) /
        completed.length /
        100;
  const tenantScore = Math.min(
    1,
    activationRate * 0.4 + completionRate * 0.4 + avgQuizScore * 0.2,
  );

  // Phishing : taux de signalement (events / users)
  const phishingReportEvents = await db.event
    .count({ where: { tenantId, type: "phishing.report" } })
    .catch(() => 0);
  const phishingReportRate =
    totalUsers === 0 ? 0 : Math.min(1, phishingReportEvents / totalUsers);

  // Certificats : on compte les utilisateurs ayant termine au moins une saison complete
  const completedByUser: Record<string, Set<string>> = {};
  for (const p of completed as { userId: string; episodeId: string }[]) {
    completedByUser[p.userId] ??= new Set();
    completedByUser[p.userId].add(p.episodeId);
  }
  let certificatesCount = 0;
  for (const sa of saisons as { episodes: { id: string }[] }[]) {
    const epIds = new Set(sa.episodes.map((e: { id: string }) => e.id));
    for (const userId of Object.keys(completedByUser)) {
      const userEps = completedByUser[userId];
      const allDone = [...epIds].every((id: string) => userEps.has(id));
      if (allDone) certificatesCount += 1;
    }
  }

  // Marketplace : modules actifs sur le tenant (saisons custom liees)
  const moduleIds = customSaisons
    .map((s: { sourceModuleId: string | null }) => s.sourceModuleId)
    .filter((id: string | null): id is string => id !== null);
  const marketplaceModulesActive = moduleIds.length;

  const modulesBySlug: Record<string, number> = {};
  const modulesByCategory: Record<string, number> = {};
  if (moduleIds.length > 0) {
    const modules = await db.marketplaceModule.findMany({
      where: { id: { in: moduleIds } },
      select: { slug: true, category: true },
    });
    for (const m of modules as { slug: string; category: string }[]) {
      modulesBySlug[m.slug] = 1;
      modulesByCategory[m.category] = (modulesByCategory[m.category] ?? 0) + 1;
    }
  }

  return {
    tenantScore,
    completionRate,
    phishingReportRate,
    totalUsers,
    activeUsers: seenAtLeastOne,
    totalEpisodes,
    completedEpisodes: completed.length,
    certificatesCount,
    marketplaceModulesActive,
    modulesBySlug,
    modulesByCategory,
    prescribedSeasons,
    strongAuth: await chargerAuthentificationForte(tenantId),
  };
}

/**
 * Resout un ArtifactSource en valeur metric (0-1) si applicable, sinon null.
 */
export function resolveMetricValue(
  artifact: ArtifactSource,
  metrics: GrcMetrics,
): number | null {
  switch (artifact.source) {
    case "tenant_score":
      return metrics.tenantScore;
    case "completion_rate":
      return metrics.completionRate;
    case "saison_prescrite":
    case "saison_tous": {
      const suivi = metrics.prescribedSeasons[String(artifact.filter?.saison)];
      return suivi ? mesurerSaison(artifact, suivi).rate : null;
    }
    case "phishing_report_rate":
      return metrics.phishingReportRate;
    case "strong_auth_rate":
      return metrics.strongAuth.rate;
    default:
      return null;
  }
}

/**
 * Construit l'URL publique d'un artifact a partir de sa source logique.
 * Le baseUrl est passe par l'endpoint pour absoluifier les liens.
 */
export function resolveArtifactUrl(
  artifact: ArtifactSource,
  baseUrl: string,
  _tenantId: string,
): string | null {
  // Les URLs renvoyees sont des PAGES DE CONSOLE (UI) destinees a etre
  // ouvertes par un humain depuis CISO Assistant / Eramba / Splunk metadata.
  // Le tenant est implicite via la session : le RSSI qui clique le lien
  // est deja authentifie sur son tenant. Si on a besoin d'un endpoint API
  // machine-to-machine (avec ?tenant=), c'est un autre code path (cf.
  // app/api/me/certificate, app/api/admin/pack-nis2/download).
  switch (artifact.source) {
    case "user_certificates":
    case "strong_auth_rate":
      return `${baseUrl}/admin/utilisateurs`;
    // Le taux d'une saison se verifie sur la matrice groupes x saisons.
    case "saison_prescrite":
    case "saison_tous":
    case "suivi_par_groupe":
      return `${baseUrl}/admin/analytics/heatmap`;
    case "pack_nis2_pdf":
      return `${baseUrl}/admin/conformite-nis2`;
    // Ces deux pieces ne sont pas produites par Humanix. Leurs adresses
    // menaient a /registre-traitements et /dpa, qui n'ont jamais existe
    // (404). Elles designent maintenant ce qui existe : le parcours RGPD de
    // l'organisation, ou se trouvent le modele de registre et l'etape qu'elle
    // declare ; et la section du centre de confiance qui decrit le contrat
    // de sous-traitance et comment l'obtenir. lib/conformite/preuves.test.ts
    // verifie que chaque adresse de cette fonction mene quelque part.
    case "registre_traitements_pdf":
      return `${baseUrl}/admin/conformite-rgpd`;
    case "dpa_pdf":
      return `${baseUrl}/securite#rgpd`;
    case "audit_trail":
      return `${baseUrl}/admin/audit`;
    case "incident_procedure":
      return `${baseUrl}/admin/incidents`;
    default:
      return null;
  }
}
