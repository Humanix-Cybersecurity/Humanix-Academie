// SPDX-License-Identifier: AGPL-3.0-or-later
// Apercu de partage d'une mission (LinkedIn, messageries).
import { OG_CONTENT_TYPE, OG_SIZE, renderOgCard } from "@/lib/og-card";
import { dureeAffichee, getMission } from "@/lib/missions/catalogue";

// Cf. app/opengraph-image.tsx pour la justification.
export const dynamic = "force-dynamic";

export const alt = "Scénario gratuit - Humanix Académie";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const mission = getMission(slug);
  return renderOgCard({
    kicker: mission
      ? `Scénario gratuit · ${dureeAffichee(mission.dureeSecondes)}`
      : "Scénario gratuit",
    title: mission?.titre ?? "Jouer un scénario",
    subtitle: "Trois décisions possibles. Hex te dit ce qui se passe ensuite.",
    bullets: ["Sans compte", "Sans email", "Fiche à partager"],
    glyph: "🦊",
  });
}
