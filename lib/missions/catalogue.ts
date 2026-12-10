// SPDX-License-Identifier: AGPL-3.0-or-later
// Catalogue des missions publiques (/jouer/<slug>).
//
// POUR AJOUTER UN CAS : une entree de plus dans MISSIONS, et c'est tout.
// L'interface, le lien stable, la fiche, la fiche d'animation, l'apercu de
// partage et le plan du site en decoulent. « Rejouer avec un autre cas »
// apparait de lui-meme des que la liste en compte deux.
//
// Cas prevus, pas encore ecrits (ne pas les annoncer tant qu'ils n'existent
// pas) : faux conseiller bancaire, faux QR code de stationnement, invitation
// inattendue a partager un fichier.
//
// REGLES D'ECRITURE, gardees par lib/missions/catalogue.test.ts :
//   - trois decisions plausibles, une seule « good » ;
//   - aucun lien, aucune adresse web, aucune coordonnee bancaire, meme
//     fictive : la simulation ne doit rien contenir de cliquable ni de
//     recopiable ;
//   - les adresses de messagerie inventees sont en `.example` (RFC 2606) ;
//   - Hex explique la consequence sans juger la personne ;
//   - textes non genres, tutoiement.
import type { MissionCase } from "./types";

const RIB_FOURNISSEUR: MissionCase = {
  slug: "rib-fournisseur",
  titre: "Ton fournisseur a changé de RIB : tu paies ou tu vérifies ?",
  accroche:
    "Une facture attendue, un nouveau RIB, une échéance vendredi. Trois décisions possibles, 90 secondes pour choisir.",
  auteur: "l'équipe Humanix Académie",
  dureeSecondes: 90,
  contexte:
    "Tu t'occupes des paiements fournisseurs. La facture de l'Atelier Durand était attendue cette semaine : 4 860 €, à régler avant vendredi. Ce matin, ce message arrive.",
  message: {
    canal: "Email reçu à 9 h 12",
    expediteur:
      "Service comptabilité, Atelier Durand (comptabilite@atelier-durand.example)",
    objet: "Changement de coordonnées bancaires - facture F-2026-118",
    corps: [
      "Bonjour,",
      "Suite à un changement de banque, merci d'utiliser dès à présent notre nouveau RIB, en pièce jointe, pour le règlement de la facture F-2026-118.",
      "L'ancien compte sera clôturé vendredi. Un virement envoyé sur l'ancien compte serait rejeté et retarderait votre prochaine livraison.",
      "Bien cordialement,",
      "Le service comptabilité",
    ],
    pieceJointe: "nouveau-rib-atelier-durand.pdf",
  },
  indices: [
    "Le numéro de facture est le bon.",
    "Le montant est celui du bon de commande.",
    "La signature et le logo sont ceux des messages précédents.",
  ],
  question: "Tu fais quoi ?",
  choices: [
    {
      id: "a",
      label:
        "Je valide le paiement sur le nouveau RIB : la facture correspond à ce qu'on attendait.",
      outcome: "bad",
      points: -20,
      consequence: "Le virement part sur le compte d'un fraudeur.",
      feedback:
        "Tout ce que tu pouvais contrôler dans ce message était juste : c'est exactement pour cela que cette fraude fonctionne. Le fraudeur a repris une vraie facture et n'a changé qu'une chose, le compte de destination. Une fois le virement parti, le faire revenir est difficile, et le vrai fournisseur attend toujours son règlement. Ce n'est pas une affaire d'attention : aucun détail du message ne pouvait te le dire. Seul un appel le pouvait.",
    },
    {
      id: "b",
      label: "Je réponds au message pour demander confirmation.",
      outcome: "neutral",
      points: 5,
      consequence: "La confirmation arrive vite. Elle vient du fraudeur.",
      feedback:
        "Douter était le bon réflexe, c'est le canal qui pose problème. Ta réponse arrive chez la personne qui a écrit le message : si c'est un fraudeur, il confirme, poliment, parfois avec un faux courrier de banque à l'appui. Une confirmation ne vaut que si elle passe par un chemin que le message n'a pas fourni.",
    },
    {
      id: "c",
      label:
        "Je suspends le paiement, j'appelle le fournisseur au numéro que nous avions déjà, puis je préviens la personne chargée de la validation.",
      outcome: "good",
      points: 25,
      consequence: "Le fournisseur n'a jamais changé de banque.",
      feedback:
        "Les trois gestes, dans l'ordre. Suspendre retire l'urgence, qui était le seul levier du message. Le numéro déjà connu (contrat, ancienne facture, fiche fournisseur) est le seul que le fraudeur n'a pas pu fournir. Et prévenir la personne chargée de la validation protège la suite : la relance « urgente » de demain ne passera pas par quelqu'un d'autre.",
    },
  ],
  titreFiche: "Changement de RIB : les trois gestes",
  gestes: [
    {
      verbe: "Suspendre",
      detail:
        "Aucun paiement vers un nouveau compte tant que le changement n'est pas confirmé. Une échéance ne change rien à cette règle.",
    },
    {
      verbe: "Vérifier par un canal connu",
      detail:
        "Appeler le numéro déjà présent dans tes dossiers : contrat, ancienne facture, fiche fournisseur. Jamais celui du message, jamais en répondant au message.",
    },
    {
      verbe: "Alerter",
      detail:
        "Prévenir la personne chargée de la validation, pour que toute l'équipe attende la confirmation avant de payer.",
    },
  ],
  aRetenir:
    "Une facture exacte ne prouve pas que le RIB est le bon. Seul un appel au numéro déjà connu le prouve.",
  animation: {
    objectif:
      "À la fin du quart d'heure, chaque personne sait quoi faire devant une demande de changement de RIB, et l'équipe a nommé qui appeler et qui prévenir.",
    materiel:
      "Un écran ou une feuille pour afficher la situation. Rien à installer, aucun compte à créer.",
    etapes: [
      {
        minutes: 2,
        titre: "Lire la situation",
        consigne:
          "Affiche le scénario et lis le message à voix haute, sans commentaire. Laisse le temps de le relire.",
      },
      {
        minutes: 3,
        titre: "Choisir, chacun pour soi",
        consigne:
          "Chaque personne note sa décision sur un papier, sans la montrer. Pas de vote à main levée : personne ne doit avoir à se justifier devant le groupe.",
      },
      {
        minutes: 5,
        titre: "Regarder les trois conséquences",
        consigne:
          "Ouvre les trois décisions l'une après l'autre et lis le mot de Hex. Demande ce qui, dans le message, donnait confiance : c'est la partie la plus utile de la discussion.",
      },
      {
        minutes: 3,
        titre: "Ramener chez nous",
        consigne:
          "Pose les trois questions ci-dessous. Note les réponses telles qu'elles viennent, y compris « on ne sait pas ».",
      },
      {
        minutes: 2,
        titre: "Décider une chose",
        consigne:
          "Choisissez une seule règle à écrire cette semaine, et qui s'en charge.",
      },
    ],
    questions: [
      "Où se trouve, chez nous, le numéro de téléphone déjà connu de chaque fournisseur ?",
      "Qui valide un changement de coordonnées bancaires, et qui le remplace en cas d'absence ?",
      "Qu'est-ce qui nous ferait payer sans vérifier : l'urgence, l'habitude, la gêne de déranger ?",
    ],
    engagement:
      "Aucun changement de RIB n'est enregistré sans un appel au numéro déjà connu, quelle que soit l'échéance et quel que soit le demandeur.",
  },
};

/** Les missions publiees, dans l'ordre ou elles sont proposees. */
export const MISSIONS: readonly MissionCase[] = [RIB_FOURNISSEUR];

/** Le cas vers lequel pointent l'accueil et /jouer. */
export const MISSION_DU_MOMENT: MissionCase = MISSIONS[0];

export function listMissions(): readonly MissionCase[] {
  return MISSIONS;
}

export function getMission(slug: string): MissionCase | null {
  return MISSIONS.find((m) => m.slug === slug) ?? null;
}

/**
 * Le cas a proposer apres celui-ci : le suivant dans la liste, en boucle.
 * `null` tant que le catalogue n'en compte qu'un : la suite « Rejouer avec un
 * autre cas » ne s'affiche alors pas.
 */
export function autreMission(slug: string): MissionCase | null {
  if (MISSIONS.length < 2) return null;
  const i = MISSIONS.findIndex((m) => m.slug === slug);
  if (i < 0) return null;
  return MISSIONS[(i + 1) % MISSIONS.length];
}

export function cheminMission(slug: string): string {
  return `/jouer/${slug}`;
}

export function cheminDecision(slug: string, choix: string): string {
  return `/jouer/${slug}/decision/${choix}`;
}

/**
 * La fiche. `apresDebrief` marque l'arrivee depuis le debrief : la page
 * propose alors les suites. Sans lui (lien partage, moteur de recherche),
 * elle propose d'abord de jouer.
 */
export function cheminFiche(slug: string, apresDebrief = false): string {
  return `/jouer/${slug}/fiche${apresDebrief ? "?suite=1" : ""}`;
}

export function cheminAnimation(slug: string): string {
  return `/jouer/${slug}/animation`;
}

/** « 90 s », « 2 min ». */
export function dureeAffichee(secondes: number): string {
  if (secondes < 120) return `${secondes} s`;
  return `${Math.round(secondes / 60)} min`;
}
