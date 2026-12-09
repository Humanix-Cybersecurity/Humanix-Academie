// SPDX-License-Identifier: AGPL-3.0-or-later
// Ou mene « Voir la démo équipe » depuis une page publique.
//
// /demo n'existe que sur l'instance de demonstration (app/demo/layout.tsx
// repond 404 ailleurs). Depuis la production commerciale, le lien sort donc
// vers le sous-domaine de demo ; un auto-hebergeur peut le changer ou le
// retirer par NEXT_PUBLIC_DEMO_URL (chaine vide = pas de demo).
//
// Meme regle que l'entree « Démo » de components/HeaderBar.tsx et de
// components/SiteFooter.tsx.
import { headers } from "next/headers";

export type LienDemo = { href: string; externe: boolean };

export function lienDemo(
  instanceDemo: boolean,
  urlPublique: string | undefined = process.env.NEXT_PUBLIC_DEMO_URL,
): LienDemo | null {
  if (instanceDemo) return { href: "/demo", externe: false };
  const url = urlPublique ?? "https://demo.humanix-academie.fr";
  if (!url) return null;
  return { href: url, externe: true };
}

/**
 * Sommes-nous sur l'instance de demo ? Meme double lecture que
 * app/layout.tsx : la variable d'environnement, ou a defaut le nom d'hote.
 */
export async function estInstanceDemo(): Promise<boolean> {
  if (process.env.DEMO_MODE === "true") return true;
  const host = ((await headers()).get("host") ?? "").toLowerCase();
  return host.startsWith("demo.");
}
