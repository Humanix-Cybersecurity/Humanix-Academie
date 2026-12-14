// SPDX-License-Identifier: AGPL-3.0-or-later
import { OG_SIZE, OG_CONTENT_TYPE, renderOgCard } from "@/lib/og-card";

// Cf. app/opengraph-image.tsx pour la justification.
export const dynamic = "force-dynamic";

export const alt = "Cyber-météo France - Les publications du CERT-FR, en clair";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image() {
  return renderOgCard({
    kicker: "Indicateur Humanix · Toutes les heures",
    title: "Les publications du CERT-FR, en clair.",
    subtitle:
      "Volume des avis et des alertes du CERT-FR. Ce n'est pas un niveau d'alerte officiel.",
    bullets: ["🟢 Calme", "🟡 Vigilance", "🔴 Très élevée"],
    glyph: "🌦️",
    accentColor: "#C0392B",
  });
}
