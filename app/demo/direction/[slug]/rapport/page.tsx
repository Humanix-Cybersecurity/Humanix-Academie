// SPDX-License-Identifier: AGPL-3.0-or-later
// /demo/direction/<slug>/rapport : un exemple de rapport d'exercice, a lire
// ou a imprimer. Une page, pas un PDF genere, et aucun envoi.
//
// Ce n'est PAS le rapport de conformite de la console (un PDF produit a
// partir des donnees reelles de l'espace) : la page le dit.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EtapesDirection from "@/components/demo/EtapesDirection";
import PrintButton from "@/components/legal/PrintButton";
import FicheGestes from "@/components/missions/FicheGestes";
import {
  CHEMIN_CHOIX_ROLE,
  CHEMIN_CONSOLE,
  EQUIPE_FICTIVE,
  cheminResultatEquipe,
  compteSur,
  phraseParticipation,
  phraseReussite,
  resultatEquipe,
} from "@/lib/demo-mode/exercice-direction";
import { getMission } from "@/lib/missions/catalogue";

export const metadata: Metadata = {
  title: "Démo direction : exemple de rapport | Humanix Académie",
  robots: { index: false, follow: false },
};

export default async function RapportEquipePage({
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
        <EtapesDirection etape={3} />
        <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-600 dark:text-accent-300">
          Exemple de rapport · données fictives
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300 leading-tight">
          Rapport d&apos;exercice
        </h1>
        <dl className="text-gray-700 dark:text-gray-200 space-y-1">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-semibold">Équipe :</dt>
            <dd>
              {EQUIPE_FICTIVE.organisation}, {EQUIPE_FICTIVE.service}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-semibold">Exercice :</dt>
            <dd>{mission.titre}</dd>
          </div>
        </dl>
        <div className="print:hidden">
          <PrintButton />
        </div>
      </header>

      <section aria-labelledby="resultat-titre" className="space-y-3">
        <h2
          id="resultat-titre"
          className="font-display text-2xl font-extrabold text-gray-900 dark:text-white"
        >
          Le résultat
        </h2>
        <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
          {phraseParticipation(resultat)} {phraseReussite(resultat)}
        </p>
        <table className="w-full text-left text-sm border-collapse">
          <caption className="sr-only">
            Nombre de personnes par décision, sur {resultat.participantes} qui
            ont joué
          </caption>
          <thead>
            <tr className="border-b-2 border-gray-300 dark:border-slate-600">
              <th scope="col" className="py-2 pr-4 font-bold">
                Décision
              </th>
              <th scope="col" className="py-2 font-bold whitespace-nowrap">
                Personnes
              </th>
            </tr>
          </thead>
          <tbody>
            {resultat.lignes.map(({ choix, nombre }) => (
              <tr
                key={choix.id}
                className="border-b border-gray-200 dark:border-slate-700 align-top"
              >
                <th scope="row" className="py-2 pr-4 font-normal">
                  {choix.label}
                </th>
                <td className="py-2 whitespace-nowrap tabular-nums">
                  {compteSur(nombre, resultat.participantes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Aucun nom, aucun classement : le résultat se lit à l&apos;échelle de
          l&apos;équipe.
        </p>
      </section>

      <FicheGestes mission={mission} />

      <section aria-labelledby="regle-titre" className="card space-y-2">
        <h2
          id="regle-titre"
          className="font-display text-xl font-extrabold text-gray-900 dark:text-white"
        >
          La règle proposée à la direction
        </h2>
        <p className="text-gray-800 dark:text-gray-100 leading-relaxed">
          {mission.animation.engagement}
        </p>
      </section>

      <aside className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed print:hidden space-y-2">
        <p>
          Ce rapport est un exemple écrit pour la démo : une page à lire ou à
          imprimer, sans envoi. Le rapport de conformité de la console est un
          autre document, un PDF produit à partir des données de l&apos;espace.
        </p>
        <p>
          <Link href={CHEMIN_CONSOLE} className="btn-primary">
            Entrer dans la console
          </Link>
        </p>
        <p>
          <Link
            href={cheminResultatEquipe(mission.slug)}
            className="underline underline-offset-4"
          >
            Revenir au résultat
          </Link>{" "}
          ·{" "}
          <Link
            href={CHEMIN_CHOIX_ROLE}
            className="underline underline-offset-4"
          >
            Revenir au choix du rôle
          </Link>
        </p>
      </aside>
    </div>
  );
}
