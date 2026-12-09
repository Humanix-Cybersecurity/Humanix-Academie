// SPDX-License-Identifier: AGPL-3.0-or-later
// La fiche d'une mission : trois gestes, une phrase a retenir. C'est ce
// qu'on garde, ce qu'on imprime et ce qu'on partage.
import type { MissionCase } from "@/lib/missions/types";

export default function FicheGestes({
  mission,
  niveauTitre = "h2",
}: {
  mission: MissionCase;
  niveauTitre?: "h1" | "h2";
}) {
  const Titre = niveauTitre;
  return (
    <section
      aria-labelledby="fiche-titre"
      className="rounded-3xl border-2 border-accent-500/40 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm"
    >
      <p className="text-xs uppercase tracking-[0.25em] font-bold text-accent-600 dark:text-accent-300 mb-2">
        La fiche réflexe
      </p>
      <Titre
        id="fiche-titre"
        className="font-display text-2xl sm:text-3xl font-extrabold text-primary-500 dark:text-accent-300 mb-6"
      >
        {mission.titreFiche}
      </Titre>
      <ol className="space-y-4 list-none p-0 m-0">
        {mission.gestes.map((geste, i) => (
          <li key={geste.verbe} className="flex gap-4">
            <span
              aria-hidden="true"
              className="flex-none flex h-10 w-10 items-center justify-center rounded-full bg-accent-500 text-white font-extrabold text-lg"
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="font-display font-extrabold text-lg text-gray-900 dark:text-white">
                {geste.verbe}
              </p>
              <p className="text-gray-700 dark:text-gray-200 leading-relaxed">
                {geste.detail}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 rounded-2xl bg-accent-50 dark:bg-slate-800 border border-accent-500/30 px-4 py-3 font-semibold text-gray-900 dark:text-white leading-relaxed">
        {mission.aRetenir}
      </p>
    </section>
  );
}
