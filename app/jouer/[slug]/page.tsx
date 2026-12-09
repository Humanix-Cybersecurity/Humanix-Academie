// SPDX-License-Identifier: AGPL-3.0-or-later
// /jouer/<slug> : une mission publique, la situation et ses trois decisions.
//
// PAGE PUBLIQUE, SANS ETAT. Ni compte, ni email, ni cookie, ni ecriture en
// base : la page ne lit que lib/missions/catalogue.ts. Elle fonctionne en
// navigation privee et sans JavaScript, puisque chaque decision est un lien
// vers sa propre page (/jouer/<slug>/decision/<choix>). Clavier, lecteur
// d'ecran et retour arriere du navigateur marchent donc d'eux-memes.
//
// Chaque etape a son adresse : la mesure d'audience deja en place compte les
// pages vues, sans evenement ni identifiant a ajouter.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import HexBackdrop from "@/components/HexBackdrop";
import MessageSimule from "@/components/missions/MessageSimule";
import {
  cheminDecision,
  cheminMission,
  dureeAffichee,
  getMission,
  listMissions,
} from "@/lib/missions/catalogue";

export function generateStaticParams() {
  return listMissions().map((m) => ({ slug: m.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) return {};
  const titre = `${mission.titre} | Scénario gratuit Humanix Académie`;
  return {
    title: titre,
    description: mission.accroche,
    alternates: { canonical: cheminMission(mission.slug) },
    openGraph: { title: mission.titre, description: mission.accroche },
    twitter: {
      card: "summary_large_image",
      title: mission.titre,
      description: mission.accroche,
    },
  };
}

export default async function MissionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) notFound();

  return (
    <HexBackdrop intensity="soft" className="bg-humanix-soft">
      <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14">
        <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-600 dark:text-accent-300 mb-3">
          Scénario gratuit · {dureeAffichee(mission.dureeSecondes)} · sans
          compte
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight mb-5">
          {mission.titre}
        </h1>
        <p className="text-lg text-gray-700 dark:text-gray-200 leading-relaxed mb-6">
          {mission.contexte}
        </p>

        <MessageSimule message={mission.message} />

        <p className="mt-5 mb-1 text-sm font-semibold text-gray-700 dark:text-gray-200">
          Ce que tu constates en le lisant :
        </p>
        <ul className="mb-8 space-y-1 text-sm text-gray-600 dark:text-gray-300 list-none p-0">
          {mission.indices.map((indice) => (
            <li key={indice} className="flex gap-2">
              <span aria-hidden="true">✓</span>
              <span>{indice}</span>
            </li>
          ))}
        </ul>

        <nav aria-labelledby="question-titre">
          <h2
            id="question-titre"
            className="font-display text-2xl font-extrabold text-gray-900 dark:text-white mb-4"
          >
            {mission.question}
          </h2>
          <ol className="space-y-3 list-none p-0 m-0">
            {mission.choices.map((choix, i) => (
              <li key={choix.id}>
                <Link
                  href={cheminDecision(mission.slug, choix.id)}
                  className="flex gap-4 items-start rounded-2xl border-2 border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-4 text-left font-semibold text-gray-900 dark:text-white shadow-sm transition-all hover:border-accent-500 hover:-translate-y-0.5 focus-visible:border-accent-500"
                >
                  <span
                    aria-hidden="true"
                    className="flex-none flex h-8 w-8 items-center justify-center rounded-full bg-primary-500 text-white font-extrabold"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 leading-snug">{choix.label}</span>
                </Link>
              </li>
            ))}
          </ol>
        </nav>

        <p className="mt-8 text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
          Situation inventée, entreprise fictive. Rien n&apos;est enregistré :
          ni ton choix, ni ton adresse.
        </p>
      </div>
    </HexBackdrop>
  );
}
