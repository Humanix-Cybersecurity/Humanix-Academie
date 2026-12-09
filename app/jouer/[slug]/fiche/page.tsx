// SPDX-License-Identifier: AGPL-3.0-or-later
// /jouer/<slug>/fiche : la fiche des trois gestes. Courte, imprimable,
// partageable : c'est l'adresse qu'on colle dans un message a l'equipe.
//
// Deux arrivees, une seule page :
//   - depuis le debrief (`?suite=1`) : la personne vient de jouer, on lui
//     propose les suites ;
//   - par un lien partage : elle n'a pas joue, on lui propose d'abord le
//     scenario, et rien d'autre.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "@/components/legal/PrintButton";
import FicheGestes from "@/components/missions/FicheGestes";
import PartagerMission from "@/components/missions/PartagerMission";
import SuitesMission from "@/components/missions/SuitesMission";
import { estInstanceDemo, lienDemo } from "@/lib/demo-mode/lien-demo";
import {
  autreMission,
  cheminFiche,
  cheminMission,
  dureeAffichee,
  getMission,
} from "@/lib/missions/catalogue";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) return {};
  const description = `${mission.gestes.map((g) => g.verbe).join(", ")}. ${mission.aRetenir}`;
  return {
    title: `${mission.titreFiche} | Humanix Académie`,
    description,
    alternates: { canonical: cheminFiche(mission.slug) },
    openGraph: { title: mission.titreFiche, description },
    twitter: {
      card: "summary_large_image",
      title: mission.titreFiche,
      description,
    },
  };
}

export default async function FichePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ suite?: string }>;
}) {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) notFound();
  const apresDebrief = (await searchParams).suite === "1";

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14 space-y-8">
      <FicheGestes mission={mission} niveauTitre="h1" />

      <div className="flex flex-col gap-3">
        <PartagerMission
          chemin={cheminFiche(mission.slug)}
          titre={mission.titreFiche}
          texte={mission.aRetenir}
        />
        <div className="print:hidden">
          <PrintButton />
        </div>
      </div>

      {apresDebrief ? (
        <SuitesMission
          mission={mission}
          autre={autreMission(mission.slug)}
          demo={lienDemo(await estInstanceDemo())}
        />
      ) : (
        <section
          aria-labelledby="jouer-titre"
          className="card print:hidden text-center"
        >
          <h2
            id="jouer-titre"
            className="font-display text-xl font-extrabold text-gray-900 dark:text-white mb-2"
          >
            Cette fiche vient d&apos;un scénario
          </h2>
          <p className="text-gray-700 dark:text-gray-200 leading-relaxed mb-4">
            {mission.accroche}
          </p>
          <Link href={cheminMission(mission.slug)} className="btn-primary">
            Jouer le scénario · {dureeAffichee(mission.dureeSecondes)}
          </Link>
        </section>
      )}
    </div>
  );
}
