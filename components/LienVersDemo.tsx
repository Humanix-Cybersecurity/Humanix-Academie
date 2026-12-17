// SPDX-License-Identifier: AGPL-3.0-or-later
// Lien vers la démo, qui mene au bon endroit selon l'instance.
//
// Ne pas ecrire href="/demo" en dur : cette page n'existe que sur
// l'instance de demonstration et repond 404 en production. Le parent passe
// `lienDemo(await estInstanceDemo())` ; un auto-hebergeur sans demo
// (NEXT_PUBLIC_DEMO_URL vide) n'affiche que `sansDemo`, rien par defaut.
import type { ReactNode } from "react";
import type { LienDemo } from "@/lib/demo-mode/lien-demo";

export default function LienVersDemo({
  demo,
  className,
  children,
  sansDemo = null,
}: {
  demo: LienDemo | null;
  className?: string;
  children: ReactNode;
  sansDemo?: ReactNode;
}) {
  if (!demo) return sansDemo;
  return (
    <a
      href={demo.href}
      className={className}
      {...(demo.externe
        ? { target: "_blank", rel: "noopener noreferrer" }
        : {})}
    >
      {children}
      {demo.externe && <span className="sr-only"> (nouvel onglet)</span>}
    </a>
  );
}
