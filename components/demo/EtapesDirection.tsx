// SPDX-License-Identifier: AGPL-3.0-or-later
// Le fil du parcours guide de la demo direction : trois etapes, celle ou
// l'on se trouve est annoncee par aria-current.
const ETAPES = ["L'exercice", "Le résultat de l'équipe", "Le rapport"] as const;

export default function EtapesDirection({ etape }: { etape: 1 | 2 | 3 }) {
  return (
    <nav aria-label="Étapes du parcours" className="print:hidden">
      <ol className="flex flex-wrap gap-x-4 gap-y-1 list-none p-0 m-0 text-sm">
        {ETAPES.map((libelle, i) => {
          const courante = i + 1 === etape;
          return (
            <li
              key={libelle}
              aria-current={courante ? "step" : undefined}
              className={
                courante
                  ? "font-bold text-accent-600 dark:text-accent-300"
                  : "text-gray-500 dark:text-gray-400"
              }
            >
              {i + 1}. {libelle}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Le rappel que rien de ce qui est montre n'est reel. */
export function MentionFictive() {
  return (
    <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
      Équipe fictive, chiffres écrits pour l&apos;exemple. Aucun message
      n&apos;est envoyé et rien n&apos;est enregistré pendant ce parcours.
    </p>
  );
}
