// SPDX-License-Identifier: AGPL-3.0-or-later
// Missions publiques : un scenario court, joue sans compte depuis l'accueil,
// LinkedIn, la veille ou la librairie.
//
// Une mission est une DONNEE. L'interface (app/jouer, components/missions)
// ne connait aucun cas en particulier : en ajouter un, c'est ajouter une
// entree dans lib/missions/catalogue.ts, rien d'autre.
//
// Les decisions reprennent la forme `Choice` du moteur d'episodes
// (lib/episodes.ts) : meme vocabulaire d'issue, meme mot de Hex dans
// `feedback`. Une mission pourra ainsi devenir un episode sans reecriture.
import type { Choice } from "@/lib/episodes";

/** Ce que la personne a sous les yeux. Du texte, jamais un lien. */
export type MissionMessage = {
  /** Libelle du canal, affiche au-dessus du message (« Email reçu »). */
  canal: string;
  expediteur: string;
  objet?: string;
  /** Paragraphes du message. */
  corps: string[];
  /** Nom d'une piece jointe, affiche comme une etiquette inerte. */
  pieceJointe?: string;
};

export type MissionChoice = Choice & {
  /** Ce qui se passe ensuite, en une phrase : le titre du debrief. */
  consequence: string;
};

export type MissionGeste = {
  /** Le verbe a retenir (« Suspendre »). */
  verbe: string;
  /** Ce que ca veut dire, concretement. */
  detail: string;
};

export type MissionEtapeAnimation = {
  minutes: number;
  titre: string;
  consigne: string;
};

export type MissionCase = {
  /** Identifiant d'URL, ASCII strict : /jouer/<slug>. Ne change jamais. */
  slug: string;
  /** La question, telle qu'elle s'affiche en titre. */
  titre: string;
  /** Une phrase pour les apercus de partage et les listes. */
  accroche: string;
  /**
   * Qui a ecrit le cas, tel qu'on le credite apres « Écrit par » :
   * « l'équipe Humanix Académie », ou le nom et la fonction choisis par la
   * personne qui l'a propose.
   */
  auteur: string;
  /** Duree annoncee, en secondes. */
  dureeSecondes: number;
  /** Le decor, en deux phrases au plus. */
  contexte: string;
  message: MissionMessage;
  /** Ce qui, dans le message, a l'air juste : c'est ce qui rend le piege credible. */
  indices: string[];
  question: string;
  /** Trois decisions plausibles, dont une seule tient les trois gestes. */
  choices: MissionChoice[];
  /** Titre de la fiche (« Changement de RIB : les trois gestes »). */
  titreFiche: string;
  /** Les trois gestes de la fiche. Toujours trois. */
  gestes: [MissionGeste, MissionGeste, MissionGeste];
  /** La phrase a garder en tete. */
  aRetenir: string;
  /** Fiche d'animation pour une personne responsable d'equipe. */
  animation: {
    objectif: string;
    materiel: string;
    etapes: MissionEtapeAnimation[];
    questions: string[];
    engagement: string;
  };
};
