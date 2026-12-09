// SPDX-License-Identifier: AGPL-3.0-or-later
// Ce qu'on propose APRES le debrief d'une mission, et seulement apres : la
// personne a joue, elle sait ce que le produit fait, on peut lui parler de la
// suite. Avant, on ne lui demande rien.
//
// Deux publics :
//   - tout le monde : rejouer (si un autre cas existe) et voir le parcours
//     d'equipe ;
//   - la personne responsable d'une equipe : la fiche d'animation et l'offre
//     Starter, gratuite jusqu'a PLAN_FREE_SEATS.starter personnes.
//
// L'exercice de crise en direct n'est PAS cite ici : la console le range en
// « Pro+ » (components/AdminSidebar.tsx) et la grille de lib/pricing.ts ne
// l'inclut pas dans Starter. La fiche d'animation est une discussion sur
// papier, pas cet exercice : le texte le dit.
import Link from "next/link";
import type { LienDemo } from "@/lib/demo-mode/lien-demo";
import {
  cheminAnimation,
  cheminMission,
  dureeAffichee,
} from "@/lib/missions/catalogue";
import type { MissionCase } from "@/lib/missions/types";
import { PLAN_FREE_SEATS } from "@/lib/plans";

export default function SuitesMission({
  mission,
  autre,
  demo,
}: {
  mission: MissionCase;
  /** Un autre cas a jouer, ou `null` s'il n'en existe pas encore. */
  autre: MissionCase | null;
  /** Lien vers la demo d'equipe, ou `null` si l'instance n'en a pas. */
  demo: LienDemo | null;
}) {
  const sieges = PLAN_FREE_SEATS.starter;
  return (
    <section aria-labelledby="suites-titre" className="print:hidden">
      <h2
        id="suites-titre"
        className="font-display text-2xl font-extrabold text-primary-500 dark:text-accent-300 mb-4"
      >
        Et maintenant ?
      </h2>
      <div className="flex flex-col sm:flex-row gap-3 mb-8">
        {autre && (
          <Link href={cheminMission(autre.slug)} className="btn-primary">
            Rejouer avec un autre cas · {dureeAffichee(autre.dureeSecondes)}
          </Link>
        )}
        {demo ? (
          <a
            href={demo.href}
            className={autre ? "btn-secondary" : "btn-primary"}
            {...(demo.externe
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {})}
          >
            Découvrir le parcours équipe
            {demo.externe && <span className="sr-only"> (nouvel onglet)</span>}
          </a>
        ) : (
          <Link
            href="/tarifs"
            className={autre ? "btn-secondary" : "btn-primary"}
          >
            Découvrir le parcours équipe
          </Link>
        )}
      </div>

      <div className="card">
        <p className="text-xs uppercase tracking-widest font-bold text-accent-600 dark:text-accent-300 mb-2">
          Tu animes une équipe ?
        </p>
        <h3 className="font-display text-xl font-extrabold text-gray-900 dark:text-white mb-2">
          Fais-le jouer à ton équipe en 15 minutes
        </h3>
        <p className="text-gray-700 dark:text-gray-200 leading-relaxed mb-4">
          La fiche d&apos;animation déroule ce scénario en réunion : une
          discussion guidée, sur papier ou à l&apos;écran, sans compte ni
          installation. Pour suivre ensuite qui a joué quoi, le parcours Starter
          est gratuit jusqu&apos;à {sieges} personnes, sans carte bancaire.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <Link href={cheminAnimation(mission.slug)} className="btn-secondary">
            Ouvrir la fiche d&apos;animation
          </Link>
          <Link href="/signup?plan=starter" className="btn-secondary">
            Créer un espace Starter gratuit
          </Link>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">
          <Link href="/tarifs" className="underline underline-offset-4">
            Voir ce que comprend chaque offre
          </Link>
        </p>
      </div>
    </section>
  );
}
