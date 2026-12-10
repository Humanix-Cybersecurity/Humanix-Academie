// SPDX-License-Identifier: AGPL-3.0-or-later
// /demo/direction : l'entree guidee de la demo direction. On choisit un
// exercice, on voit ce qu'une equipe en a fait, on ouvre un exemple de
// rapport. La console vient apres.
//
// Pages statiques : elles ne lisent que lib/missions/catalogue.ts et
// lib/demo-mode/exercice-direction.ts. Aucune base, aucun envoi.
// app/demo/layout.tsx repond 404 hors de l'instance de demo.
import type { Metadata } from "next";
import Link from "next/link";
import EtapesDirection, {
  MentionFictive,
} from "@/components/demo/EtapesDirection";
import {
  CHEMIN_CHOIX_ROLE,
  CHEMIN_CONSOLE,
  EQUIPE_FICTIVE,
  cheminResultatEquipe,
  exercicesDirection,
} from "@/lib/demo-mode/exercice-direction";
import { cheminMission, dureeAffichee } from "@/lib/missions/catalogue";

export const metadata: Metadata = {
  title: "Démo direction : un exercice d'équipe | Humanix Académie",
  description:
    "Choisis un exercice, regarde le résultat d'une équipe fictive, ouvre un exemple de rapport.",
  robots: { index: false, follow: false },
};

export default function DemoDirectionPage() {
  const exercices = exercicesDirection();
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14 space-y-8">
      <header className="space-y-4">
        <EtapesDirection etape={1} />
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight">
          Choisis un exercice pour ton équipe
        </h1>
        <p className="text-lg text-gray-700 dark:text-gray-200 leading-relaxed">
          Un exercice, c&apos;est une situation courte que chaque personne joue
          seule. Tu vois ensuite ce que l&apos;équipe a décidé, sans aucun nom.
          Ici, l&apos;équipe est le service {EQUIPE_FICTIVE.service} de{" "}
          {EQUIPE_FICTIVE.organisation}.
        </p>
      </header>

      <ul className="space-y-4 list-none p-0 m-0">
        {exercices.map((mission) => (
          <li key={mission.slug} className="card space-y-3">
            <p className="text-xs uppercase tracking-widest font-bold text-accent-600 dark:text-accent-300">
              {dureeAffichee(mission.dureeSecondes)} par personne
            </p>
            <h2 className="font-display text-xl font-extrabold text-gray-900 dark:text-white leading-snug">
              {mission.titre}
            </h2>
            <p className="text-gray-700 dark:text-gray-200 leading-relaxed">
              {mission.accroche}
            </p>
            <div className="flex flex-wrap gap-4 items-center">
              <Link
                href={cheminResultatEquipe(mission.slug)}
                className="btn-primary"
              >
                Voir le résultat de l&apos;équipe
              </Link>
              <Link
                href={cheminMission(mission.slug)}
                className="text-sm underline underline-offset-4"
              >
                Jouer d&apos;abord le scénario
              </Link>
            </div>
          </li>
        ))}
      </ul>

      <MentionFictive />

      <p className="text-sm text-gray-600 dark:text-gray-300">
        <Link href={CHEMIN_CONSOLE} className="underline underline-offset-4">
          Entrer directement dans la console
        </Link>{" "}
        ·{" "}
        <Link href={CHEMIN_CHOIX_ROLE} className="underline underline-offset-4">
          Revenir au choix du rôle
        </Link>
      </p>
    </div>
  );
}
