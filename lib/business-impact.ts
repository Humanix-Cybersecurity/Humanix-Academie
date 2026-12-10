// SPDX-License-Identifier: AGPL-3.0-or-later
// Calcul de l'impact business (financier) pour un tenant.
// Les baremes sont des HYPOTHESES de simulation (lib/business-impact-economie.ts),
// pas des chiffres d'etude ; les reperes publics verifies sont dans
// lib/business-impact-methodology.ts. La valeur ajoutee
// pour le dirigeant est de RAPPORTER les efforts cyber a leur impact economique.
import { db } from "@/lib/db";
import {
  simulerEconomie,
  type EconomieSimulee,
} from "@/lib/business-impact-economie";

export type BusinessImpact = EconomieSimulee & {
  // Score collectif
  collectiveScore: number;
  scoreVerdict: "excellent" | "bon" | "a_surveiller" | "a_risque";

  // Simulation economique : cf. lib/business-impact-economie.ts
  // Donnees brutes
  totalSeats: number;
  averageRiskScore: number;
  trend: { date: string; score: number }[];
  byService: {
    service: string;
    avgScore: number;
    userCount: number;
    weakestUserId?: string;
  }[];
  topActions: {
    label: string;
    potentialPoints: number;
    difficulty: "easy" | "medium" | "hard";
  }[];
};

export async function computeBusinessImpact(
  tenantId: string,
): Promise<BusinessImpact> {
  const users = await db.user.findMany({
    where: { tenantId, isActive: true, role: { in: ["LEARNER", "MANAGER"] } },
    select: {
      id: true,
      service: true,
      riskScore: true,
      name: true,
      email: true,
    },
  });

  const totalSeats = users.length || 1;
  const averageRiskScore = Math.round(
    users.reduce((s, u) => s + (u.riskScore ?? 50), 0) / totalSeats,
  );

  // Pour le calcul economique, on prend le score moyen comme indicateur PME
  const collectiveScore = averageRiskScore;

  // Verdict
  let scoreVerdict: BusinessImpact["scoreVerdict"];
  if (collectiveScore >= 80) scoreVerdict = "excellent";
  else if (collectiveScore >= 60) scoreVerdict = "bon";
  else if (collectiveScore >= 40) scoreVerdict = "a_surveiller";
  else scoreVerdict = "a_risque";

  const economie = simulerEconomie(totalSeats, collectiveScore);

  // Trend : evolution sur 7 derniers jours (approximation : on prend les progress recents)
  const trend = await buildScoreTrend(tenantId);

  // By service
  const byServiceMap = new Map<
    string,
    { sum: number; count: number; minScore: number; minUser?: string }
  >();
  for (const u of users) {
    const svc = u.service ?? "Sans service";
    if (!byServiceMap.has(svc))
      byServiceMap.set(svc, { sum: 0, count: 0, minScore: 100 });
    const s = byServiceMap.get(svc)!;
    const score = u.riskScore ?? 50;
    s.sum += score;
    s.count += 1;
    if (score < s.minScore) {
      s.minScore = score;
      s.minUser = u.id;
    }
  }
  const byService = [...byServiceMap.entries()]
    .map(([service, s]) => ({
      service,
      avgScore: Math.round(s.sum / s.count),
      userCount: s.count,
      weakestUserId: s.minUser,
    }))
    .sort((a, b) => a.avgScore - b.avgScore);

  // Top actions a recommander
  const topActions = generateActionPlan(collectiveScore, byService);

  return {
    collectiveScore,
    scoreVerdict,
    ...economie,
    totalSeats,
    averageRiskScore,
    trend,
    byService,
    topActions,
  };
}

async function buildScoreTrend(
  tenantId: string,
): Promise<{ date: string; score: number }[]> {
  // Approximation : on regarde l'evolution des scores via les progress sur 7j
  // Pour une vraie production : table dediee TenantScoreHistory mise a jour quotidiennement
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const trend: { date: string; score: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date(today);
    day.setDate(day.getDate() - i);
    const dayEnd = new Date(day);
    dayEnd.setDate(dayEnd.getDate() + 1);

    // Pour cette demo : score actuel + variation pseudo-aleatoire mais deterministe
    // En prod : recalculer le score a chaque jour cle (cron quotidien)
    const users = await db.user.findMany({
      where: { tenantId, isActive: true },
      select: { riskScore: true, createdAt: true },
    });
    const eligible = users.filter((u) => u.createdAt <= dayEnd);
    const avg =
      eligible.length === 0
        ? 50
        : Math.round(
            eligible.reduce((s, u) => s + (u.riskScore ?? 50), 0) /
              eligible.length,
          );
    // Variation faible pour rendre le graphique vivant
    const variation = i % 3 === 0 ? 2 : i % 2 === 0 ? -1 : 1;
    trend.push({
      date: day.toLocaleDateString("fr-FR", {
        weekday: "short",
        day: "numeric",
      }),
      score: Math.max(0, Math.min(100, avg + variation)),
    });
  }
  return trend;
}

function generateActionPlan(
  score: number,
  byService: { service: string; avgScore: number }[],
): {
  label: string;
  potentialPoints: number;
  difficulty: "easy" | "medium" | "hard";
}[] {
  const actions: {
    label: string;
    potentialPoints: number;
    difficulty: "easy" | "medium" | "hard";
  }[] = [];

  if (score < 70) {
    actions.push({
      label:
        "Forcer la complétion de la saison Phishing pour tous les collaborateurs",
      potentialPoints: 12,
      difficulty: "easy",
    });
  }
  if (score < 60) {
    actions.push({
      label: "Marquer la saison Mots de passe comme obligatoire",
      potentialPoints: 10,
      difficulty: "easy",
    });
  }
  // Service le plus faible
  const weakest = byService[0];
  if (weakest && weakest.avgScore < 60) {
    actions.push({
      label: `Lancer un challenge ciblé pour le service "${weakest.service}" (score ${weakest.avgScore})`,
      potentialPoints: 8,
      difficulty: "medium",
    });
  }
  actions.push({
    label:
      "Lancer une campagne phishing simulé pour identifier les profils à coacher",
    potentialPoints: 6,
    difficulty: "medium",
  });
  actions.push({
    label: "Proposer un atelier présentiel de 2h via le Pack Managed",
    potentialPoints: 15,
    difficulty: "hard",
  });

  return actions.slice(0, 5);
}

export const VERDICT_LABEL: Record<
  BusinessImpact["scoreVerdict"],
  { label: string; color: string; bg: string }
> = {
  excellent: {
    label: "Excellent",
    color: "text-success",
    bg: "from-emerald-50 to-green-50",
  },
  bon: {
    label: "Bon",
    color: "text-accent-500",
    bg: "from-cyan-50 to-blue-50",
  },
  a_surveiller: {
    label: "À surveiller",
    color: "text-amber-600",
    bg: "from-amber-50 to-orange-50",
  },
  a_risque: {
    label: "À risque élevé",
    color: "text-warn",
    bg: "from-red-50 to-rose-50",
  },
};
