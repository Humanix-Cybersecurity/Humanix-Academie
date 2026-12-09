// SPDX-License-Identifier: AGPL-3.0-or-later
// /jouer/<slug>/animation : la fiche d'animation, pour la personne qui veut
// faire jouer le scenario a son equipe en un quart d'heure. Imprimable.
//
// C'est une discussion guidee, sur papier ou a l'ecran. Ce n'est PAS
// l'exercice de crise en direct de la console (salle d'attente, votes, score
// collectif) : la page le dit, pour ne rien laisser croire sur ce que
// comprend une offre.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "@/components/legal/PrintButton";
import FicheGestes from "@/components/missions/FicheGestes";
import {
  cheminAnimation,
  cheminMission,
  getMission,
} from "@/lib/missions/catalogue";
import { PLAN_FREE_SEATS } from "@/lib/plans";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) return {};
  return {
    title: `Fiche d'animation, 15 minutes - ${mission.titre}`,
    description: mission.animation.objectif,
    alternates: { canonical: cheminAnimation(mission.slug) },
  };
}

export default async function AnimationPage({ params }: { params: Params }) {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) notFound();
  const { animation } = mission;
  const total = animation.etapes.reduce((s, e) => s + e.minutes, 0);
  // Bornes de chaque etape : « 0 a 2 min », « 2 a 5 min »...
  const bornes = animation.etapes.map((etape, i) => {
    const de = animation.etapes
      .slice(0, i)
      .reduce((somme, e) => somme + e.minutes, 0);
    return { etape, de, a: de + etape.minutes };
  });

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14 space-y-8">
      <header>
        <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-600 dark:text-accent-300 mb-3">
          Fiche d&apos;animation · {total} minutes
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight mb-4">
          {mission.titre}
        </h1>
        <p className="text-lg text-gray-700 dark:text-gray-200 leading-relaxed">
          {animation.objectif}
        </p>
        <p className="mt-3 text-gray-600 dark:text-gray-300">
          <span className="font-semibold">Ce qu&apos;il te faut :</span>{" "}
          {animation.materiel}
        </p>
        <div className="mt-4 flex flex-wrap gap-4 items-center print:hidden">
          <Link href={cheminMission(mission.slug)} className="btn-secondary">
            Ouvrir le scénario à projeter
          </Link>
          <PrintButton />
        </div>
      </header>

      <section aria-labelledby="deroule-titre">
        <h2
          id="deroule-titre"
          className="font-display text-2xl font-extrabold text-gray-900 dark:text-white mb-4"
        >
          Le déroulé
        </h2>
        <ol className="space-y-4 list-none p-0 m-0">
          {bornes.map(({ etape, de, a }) => (
            <li key={etape.titre} className="card">
              <p className="text-sm font-bold text-accent-600 dark:text-accent-300 tabular-nums">
                {de} à {a} min
              </p>
              <h3 className="font-display text-lg font-extrabold text-gray-900 dark:text-white">
                {etape.titre}
              </h3>
              <p className="text-gray-700 dark:text-gray-200 leading-relaxed">
                {etape.consigne}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="questions-titre">
        <h2
          id="questions-titre"
          className="font-display text-2xl font-extrabold text-gray-900 dark:text-white mb-4"
        >
          Les trois questions à poser
        </h2>
        <ol className="space-y-2 list-decimal pl-6 text-gray-800 dark:text-gray-100 leading-relaxed">
          {animation.questions.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
      </section>

      <FicheGestes mission={mission} />

      <section aria-labelledby="regle-titre" className="card">
        <h2
          id="regle-titre"
          className="font-display text-xl font-extrabold text-gray-900 dark:text-white mb-2"
        >
          La règle à écrire
        </h2>
        <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
          {animation.engagement}
        </p>
      </section>

      <aside className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed print:hidden">
        <p>
          Cette fiche se suffit à elle-même : aucun compte n&apos;est
          nécessaire. Pour que chaque personne rejoue ensuite à son rythme et
          que tu voies où en est l&apos;équipe, le parcours Starter est gratuit
          jusqu&apos;à {PLAN_FREE_SEATS.starter} personnes.{" "}
          <Link
            href="/signup?plan=starter"
            className="underline underline-offset-4"
          >
            Créer un espace Starter
          </Link>
          .
        </p>
        <p className="mt-2">
          L&apos;exercice de crise en direct, où toute l&apos;équipe vote en
          même temps depuis la console, est une autre fonction : elle ne fait
          pas partie de Starter.{" "}
          <Link href="/tarifs" className="underline underline-offset-4">
            Voir ce que comprend chaque offre
          </Link>
          .
        </p>
      </aside>
    </div>
  );
}
