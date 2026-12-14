// SPDX-License-Identifier: AGPL-3.0-or-later
// Bandeau fin (4px) tout en haut du site, couleur dynamique selon la
// cyber-meteo France. Aucun concurrent ne fait ca - c'est une signature
// visuelle qui rend la cyber-meteo presente partout dans l'UI.
//
// A11y : aria-hidden="true" car purement decoratif, l'info textuelle reste
// disponible via /cyber-meteo et le composant CyberMeteoBadge.
//
// Server component pour éviter un fetch cote client a chaque page.

import { getCyberMeteo, type AlertLevel } from "@/lib/cyber-meteo";

// Les cles sont celles de `AlertLevel`. Elles etaient en anglais (green,
// amber, red) alors que le calcul rend vert, jaune, rouge : la barre restait
// verte a tous les niveaux sauf orange.
export const COLOR_BY_LEVEL: Record<AlertLevel, string> = {
  vert: "#10B981",
  jaune: "#F59E0B",
  orange: "#E67E22",
  rouge: "#C0392B",
};

export default async function CyberMeteoTopBar() {
  let level: AlertLevel;
  try {
    level = (await getCyberMeteo()).level;
  } catch {
    level = "vert";
  }
  const color = COLOR_BY_LEVEL[level] ?? COLOR_BY_LEVEL.vert;

  return (
    <div
      aria-hidden="true"
      className="h-1 w-full"
      style={{
        background: `linear-gradient(90deg, ${color} 0%, ${color}dd 50%, ${color} 100%)`,
        backgroundSize: "200% 100%",
        animation: "gradientShift 8s ease infinite",
      }}
      title={`Cyber-météo France : ${level}`}
    />
  );
}
