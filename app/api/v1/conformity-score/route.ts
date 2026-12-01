// SPDX-License-Identifier: AGPL-3.0-or-later
// GET /api/v1/conformity-score - score global de conformité cyber humaine
import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api-auth";
import { calculerScoreConformite } from "@/lib/conformite/score-global";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const a = await authenticateApiKey(req);
  if (!a.ok) return NextResponse.json({ error: a.error }, { status: a.status });

  const [users, saisons, allProgress] = await Promise.all([
    db.user.findMany({
      where: { tenantId: a.tenantId!, isActive: true, role: "LEARNER" },
    }),
    // Multi-tenant : saisons globales + custom du tenant uniquement
    db.saison.findMany({
      where: {
        isPublished: true,
        OR: [{ tenantId: null }, { tenantId: a.tenantId! }],
      },
      include: { episodes: true },
    }),
    db.progress.findMany({
      where: { tenantId: a.tenantId!, status: "COMPLETED" },
    }),
  ]);

  // Une seule population : seules comptent les progressions des comptes
  // d'apprenant actifs, sur les episodes de ces saisons. Sans ce tri, un
  // compte d'administration qui parcourait les modules gonflait le score,
  // jusqu'a depasser 100 (cf. lib/conformite/score-global.ts).
  const score = calculerScoreConformite({
    sieges: users.map((u) => u.id),
    episodes: saisons.flatMap((s) => s.episodes.map((e) => e.id)),
    terminees: allProgress,
  });

  return NextResponse.json({
    data: { ...score, computedAt: new Date().toISOString() },
    meta: { tenantId: a.tenantId },
  });
}
