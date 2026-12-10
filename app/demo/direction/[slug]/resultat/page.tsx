// SPDX-License-Identifier: AGPL-3.0-or-later
// /demo/direction/<slug>/resultat : ce qu'une equipe fictive a decide.
//
// Des comptes avec leur denominateur, jamais de noms, jamais de classement :
// un resultat d'equipe sert a choisir une regle, pas a designer quelqu'un.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EtapesDirection, {
  MentionFictive,
} from "@/components/demo/EtapesDirection";
import {
  CHEMIN_DIRECTION,
  EQUIPE_FICTIVE,
  cheminRapportEquipe,
  compteSur,
  phraseParticipation,
  phraseReussite,
  resultatEquipe,
} from "@/lib/demo-mode/exercice-direction";
import { getMission } from "@/lib/missions/catalogue";

export const metadata: Metadata = {
  title: "Démo direction : le résultat de l'équipe | Humanix Académie",
  robots: { index: false, follow: false },
};

const LIBELLE_ISSUE = {
  good: "Les trois gestes",
  neutral: "Un premier réflexe, pas encore les trois gestes",
  bad: "Aucun des trois gestes",
} as const;

export default async function ResultatEquipePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const mission = getMission(slug);
  const resultat = mission ? resultatEquipe(mission) : null;
  if (!mission || !resultat) notFound();

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14 space-y-8">
      <header className="space-y-4">
        <EtapesDirection etape={2} />
        <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-600 dark:text-accent-300">
          {EQUIPE_FICTIVE.organisation} · {EQUIPE_FICTIVE.service}
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight">
          {phraseReussite(resultat)}
        </h1>
        <p className="text-lg text-gray-700 dark:text-gray-200 leading-relaxed">
          {phraseParticipation(resultat)}
        </p>
        <p className="text-gray-700 dark:text-gray-200 leading-relaxed">
          L&apos;exercice : {mission.titre}
        </p>
      </header>

      <section aria-labelledby="repartition-titre" className="space-y-4">
        <h2
          id="repartition-titre"
          className="font-display text-2xl font-extrabold text-gray-900 dark:text-white"
        >
          Les trois décisions
        </h2>
        <ol className="space-y-3 list-none p-0 m-0">
          {resultat.lignes.map(({ choix, nombre }) => (
            <li key={choix.id} className="card space-y-2">
              <p className="font-display text-lg font-extrabold text-gray-900 dark:text-white tabular-nums">
                {compteSur(nombre, resultat.participantes)}
              </p>
              <p className="text-sm font-bold text-accent-600 dark:text-accent-300">
                {LIBELLE_ISSUE[choix.outcome]}
              </p>
              <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
                {choix.label}
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                {choix.consequence}
              </p>
              <div
                aria-hidden="true"
                className="h-2 rounded-full bg-gray-200 dark:bg-slate-700 overflow-hidden"
              >
                <div
                  className="h-full bg-accent-500"
                  style={{
                    width: `${Math.round((nombre / resultat.participantes) * 100)}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="lecture-titre" className="card space-y-2">
        <h2
          id="lecture-titre"
          className="font-display text-xl font-extrabold text-gray-900 dark:text-white"
        >
          Ce que ce résultat dit, et ne dit pas
        </h2>
        <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
          Il dit où l&apos;équipe en est devant cette situation, et quelle règle
          écrire en premier. Il ne dit pas qui a choisi quoi : aucun nom
          n&apos;apparaît, il n&apos;y a pas de classement.
        </p>
      </section>

      <div className="flex flex-wrap gap-4 items-center">
        <Link href={cheminRapportEquipe(mission.slug)} className="btn-primary">
          Ouvrir l&apos;exemple de rapport
        </Link>
        <Link
          href={CHEMIN_DIRECTION}
          className="text-sm underline underline-offset-4"
        >
          Revenir aux exercices
        </Link>
      </div>

      <MentionFictive />
    </div>
  );
}
