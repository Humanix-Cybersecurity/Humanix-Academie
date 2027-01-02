// SPDX-License-Identifier: AGPL-3.0-or-later
// La liste des personnes remerciees pour un signalement de securite, telle
// que l'affichent /securite et /securite/rapport-audit. Composant serveur,
// sans etat : il ne fait que mettre en forme lib/securite/remerciements.ts.
//
// La taille et la couleur du texte viennent de la page qui l'accueille : les
// deux pages n'ecrivent pas leurs listes a la meme taille.

import { dateLongueParis } from "@/lib/date-paris";
import {
  REMERCIEMENTS,
  lienAvis,
  type Remerciement,
} from "@/lib/securite/remerciements";

const LIEN = "font-semibold text-accent-500 underline underline-offset-4";

export default function Remerciements({
  entrees = REMERCIEMENTS,
  className = "",
}: {
  /** Pour les tests ; les pages affichent la liste du module. */
  entrees?: readonly Remerciement[];
  className?: string;
}) {
  if (entrees.length === 0) {
    return (
      <p className={className}>
        Aucun signalement externe n'a encore donné lieu à un avis de sécurité.
      </p>
    );
  }
  return (
    <ul className={className}>
      {entrees.map((r) => (
        <li key={r.avis}>
          <strong>
            {r.lien ? (
              <a href={r.lien} rel="noopener noreferrer" className={LIEN}>
                {r.nom}
              </a>
            ) : (
              r.nom
            )}
          </strong>
          {", "}
          <time dateTime={r.date}>{dateLongueParis(r.date)}</time>. {r.sujet}.
          Gravité {r.gravite}, corrigé dans la version {r.version}.{" "}
          <a href={lienAvis(r.avis)} rel="noopener noreferrer" className={LIEN}>
            Avis {r.avis}
          </a>
        </li>
      ))}
    </ul>
  );
}
