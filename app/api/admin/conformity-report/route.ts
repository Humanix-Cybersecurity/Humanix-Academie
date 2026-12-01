// SPDX-License-Identifier: AGPL-3.0-or-later
// Generation et telechargement du rapport de conformité PDF
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { auth } from "@/lib/auth";
import { getCurrentTenantId } from "@/lib/current-tenant";
import {
  calculerScoreConformite,
  progressionsComptees,
} from "@/lib/conformite/score-global";
import { db } from "@/lib/db";
import { ConformityReport } from "@/lib/pdf-report";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const role = session.user!.role;
  if (role !== "ADMIN" && role !== "MANAGER" && role !== "SUPERADMIN") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const tenantId = await getCurrentTenantId();

  const [tenant, users, saisons, toutesProgressions] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId } }),
    db.user.findMany({ where: { tenantId, role: "LEARNER", isActive: true } }),
    // Multi-tenant : saisons globales + custom du tenant uniquement
    db.saison.findMany({
      where: {
        isPublished: true,
        OR: [{ tenantId: null }, { tenantId }],
      },
      include: { episodes: true },
    }),
    db.progress.findMany({
      where: { tenantId, status: "COMPLETED" },
      include: {
        user: { select: { id: true, name: true, email: true, service: true } },
      },
    }),
  ]);

  if (!tenant)
    return NextResponse.json({ error: "tenant_not_found" }, { status: 404 });

  // Une seule population pour tout le rapport : les comptes d'apprenant
  // actifs, et leurs seules progressions sur les episodes de ces saisons.
  // Avant, les episodes termines par les autres comptes (administration,
  // RSSI, comptes desactives) entraient dans le score imprime sur ce PDF
  // (cf. lib/conformite/score-global.ts).
  const sieges = users.map((u) => u.id);
  const episodes = saisons.flatMap((s) => s.episodes.map((e) => e.id));
  const allProgress = progressionsComptees(
    toutesProgressions,
    sieges,
    episodes,
  );
  const score = calculerScoreConformite({
    sieges,
    episodes,
    terminees: allProgress,
  });
  const { totalSeats, activationRate, completedEpisodes, conformityScore } =
    score;
  const seenAtLeastOne = score.activatedSeats;
  const totalEpisodes = episodes.length;
  // Sur le rapport NIS2/conformité : on utilise le score de MAITRISE (riskScore
  // moyen, borne 0..100) plutot que la moyenne des Progress.score qui est de
  // l'XP brute (peut depasser 100, faux ami sur un PDF de conformité). L'XP
  // brute reste expose en "totalXP" pour la gamification.
  const averageScore =
    totalSeats === 0
      ? 0
      : Math.round(
          users.reduce((s, u) => s + (u.riskScore ?? 50), 0) / totalSeats,
        );
  const saisonsBreakdown = saisons.map((s) => {
    const completedBy = new Set<string>();
    for (const u of users) {
      const userEps = allProgress.filter(
        (p) => p.user.id === u.id && p.saisonId === s.id,
      );
      if (s.episodes.length > 0 && userEps.length === s.episodes.length) {
        completedBy.add(u.id);
      }
    }
    return {
      name: s.title,
      completed: completedBy.size,
      total: totalSeats,
      pct:
        totalSeats === 0
          ? 0
          : Math.round((completedBy.size / totalSeats) * 100),
    };
  });

  const team = users.map((u) => {
    const ups = allProgress.filter((p) => p.user.id === u.id);
    const last = ups.sort(
      (a, b) =>
        (b.completedAt?.getTime() || 0) - (a.completedAt?.getTime() || 0),
    )[0];
    return {
      name: u.name || u.email.split("@")[0],
      service: u.service ?? "-",
      episodesDone: ups.length,
      totalEpisodes,
      xp: ups.reduce((s, p) => s + (p.score || 0), 0),
      lastActivity: last?.completedAt
        ? new Date(last.completedAt).toLocaleDateString("fr-FR")
        : null,
    };
  });
  team.sort((a, b) => b.xp - a.xp);

  const generatedBy = session.user.name ?? session.user!.email ?? "Admin";

  const buffer = await renderToBuffer(
    ConformityReport({
      tenantName: tenant.name,
      generatedAt: new Date(),
      generatedBy,
      stats: {
        totalSeats,
        activatedSeats: seenAtLeastOne,
        activationRate,
        completedEpisodes,
        totalEpisodes,
        averageScore,
        conformityScore,
      },
      saisonsBreakdown,
      team,
    }),
  );

  const filename = `humanix-conformité-${tenant.slug}-${new Date().toISOString().split("T")[0]}.pdf`;

  return new NextResponse(buffer as any, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
