// SPDX-License-Identifier: AGPL-3.0-or-later
// Petits utilitaires partages par les pieces jouables des reseaux sociaux.

/** Initiales d'un nom affiche, pour l'avatar (deux lettres au plus). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((s) => s.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
