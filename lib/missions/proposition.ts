// SPDX-License-Identifier: AGPL-3.0-or-later
// « Proposer un scénario » : l'entree de la page /communaute pour qui veut
// ecrire un cas du scenario gratuit (/jouer).
//
// C'EST UN EMAIL, PAS UN FORMULAIRE. Le bouton ouvre le logiciel de
// messagerie de la personne avec une trame a remplir. Rien n'est envoye par
// la plateforme, rien n'est enregistre, rien n'est publie sans relecture :
// la page le dit, et le bouton s'appelle « par email » pour ne pas laisser
// croire a un depot en ligne.
//
// La trame suit les champs d'un cas (lib/missions/types.ts) : ce qui est
// demande est exactement ce qu'il faut pour l'ecrire.

export const ADRESSE_PROPOSITION = "contact@humanix-cybersecurity.fr";
export const OBJET_PROPOSITION = "Proposition de scénario";

/** La licence sous laquelle un scenario retenu est publie. */
export const LICENCE_SCENARIO = "CC BY-SA 4.0";

export const TRAME_PROPOSITION = [
  "Bonjour,",
  "",
  "Je propose un scénario pour Humanix Académie.",
  "",
  "1. La situation (qui est la personne, ce qu'elle est en train de faire) :",
  "",
  "2. Le message ou l'appel qu'elle reçoit (inventé, sans vrai nom ni vraie adresse) :",
  "",
  "3. Ce qui, dans ce message, a l'air juste :",
  "",
  "4. Trois décisions plausibles, dont une seule est la bonne :",
  "",
  "5. Les trois gestes à retenir :",
  "",
  "6. D'où vient ce cas (ton métier, sans nommer d'organisation ni de personne) :",
  "",
  "7. Comment veux-tu que l'on te crédite (nom et fonction, ou sans nom) :",
  "",
  `J'accepte que ce scénario, s'il est retenu, soit publié sous licence ${LICENCE_SCENARIO}.`,
].join("\n");

// encodeURIComponent laisse passer l'apostrophe et les parentheses, que
// certaines messageries coupent : on les encode aussi.
function encoder(texte: string): string {
  return encodeURIComponent(texte).replace(
    /['()]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Le lien `mailto:` du bouton, objet et trame encodes. */
export function lienProposition(): string {
  return `mailto:${ADRESSE_PROPOSITION}?subject=${encoder(
    OBJET_PROPOSITION,
  )}&body=${encoder(TRAME_PROPOSITION)}`;
}
