// SPDX-License-Identifier: AGPL-3.0-or-later
// /jouer/<slug>/decision/<choix> : le debrief. Hex dit ce qui se passe
// apres la decision prise, tout de suite, sans juger la personne. Les deux
// autres decisions restent a portee : on apprend autant de ce qu'on n'a pas
// choisi.
//
// Rien d'autre n'est propose ici que la fiche : les suites (rejouer, equipe,
// offre) viennent apres le debrief, sur la fiche.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import HexBackdrop from "@/components/HexBackdrop";
import HexMascot from "@/components/HexMascot";
import {
  cheminDecision,
  cheminFiche,
  cheminMission,
  getMission,
} from "@/lib/missions/catalogue";
import type { MissionChoice } from "@/lib/missions/types";

type Params = Promise<{ slug: string; choix: string }>;

// Le ton de l'annonce suit l'issue du moteur d'episodes, avec ses mots :
// jamais « faux », jamais « erreur ».
const ISSUE: Record<
  MissionChoice["outcome"],
  {
    etiquette: string;
    humeur: "celebrate" | "thinking" | "curious";
    cadre: string;
  }
> = {
  good: {
    etiquette: "Bien joué",
    humeur: "celebrate",
    cadre: "border-green-500/50 bg-green-50 dark:bg-green-950/30",
  },
  neutral: {
    etiquette: "Presque",
    humeur: "thinking",
    cadre: "border-amber-500/50 bg-amber-50 dark:bg-amber-950/30",
  },
  bad: {
    etiquette: "Pas grave, on apprend",
    humeur: "curious",
    cadre: "border-amber-500/50 bg-amber-50 dark:bg-amber-950/30",
  },
};

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  const mission = getMission(slug);
  if (!mission) return {};
  return {
    title: `Ce qui se passe ensuite - ${mission.titre}`,
    description: mission.accroche,
    // Le debrief n'a de sens qu'apres la situation : c'est elle qu'on
    // reference.
    alternates: { canonical: cheminMission(mission.slug) },
    robots: { index: false, follow: true },
  };
}

export default async function DecisionPage({ params }: { params: Params }) {
  const { slug, choix } = await params;
  const mission = getMission(slug);
  if (!mission) notFound();
  const decision = mission.choices.find((c) => c.id === choix);
  if (!decision) notFound();
  const issue = ISSUE[decision.outcome];
  const autres = mission.choices.filter((c) => c.id !== decision.id);

  return (
    <HexBackdrop intensity="soft" className="bg-humanix-soft">
      <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14">
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">
          <span className="font-semibold">Ta décision :</span> {decision.label}
        </p>

        <div className={`rounded-3xl border-2 p-6 sm:p-8 mb-8 ${issue.cadre}`}>
          <div className="flex items-start gap-4">
            <HexMascot mood={issue.humeur} size="md" />
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-widest font-bold text-gray-700 dark:text-gray-200 mb-1">
                {issue.etiquette}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white leading-tight mb-3">
                {decision.consequence}
              </h1>
              <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
                {decision.feedback}
              </p>
            </div>
          </div>
        </div>

        <Link
          href={cheminFiche(mission.slug, true)}
          className="btn-primary w-full sm:w-auto text-lg"
        >
          Voir la fiche des trois gestes
        </Link>

        <nav aria-labelledby="autres-titre" className="mt-10">
          <h2
            id="autres-titre"
            className="font-display text-lg font-extrabold text-gray-900 dark:text-white mb-3"
          >
            Et avec une autre décision ?
          </h2>
          <ul className="space-y-2 list-none p-0 m-0">
            {autres.map((autre) => (
              <li key={autre.id}>
                <Link
                  href={cheminDecision(mission.slug, autre.id)}
                  className="block rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-gray-800 dark:text-gray-100 hover:border-accent-500"
                >
                  {autre.label}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm">
            <Link
              href={cheminMission(mission.slug)}
              className="underline underline-offset-4 text-accent-700 dark:text-accent-300"
            >
              Relire la situation
            </Link>
          </p>
        </nav>
      </div>
    </HexBackdrop>
  );
}
