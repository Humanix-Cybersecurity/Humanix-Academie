// SPDX-License-Identifier: AGPL-3.0-or-later
// Le parcours guide de la demo direction : choisir un exercice, voir le
// resultat d'une equipe, ouvrir un exemple de rapport. Trois pages statiques
// sous /demo/direction, avant la console.
//
// TOUT EST FICTIF ET ECRIT A LA MAIN. Rien ne vient de la base, rien n'y est
// ecrit, aucun message ne part : la demo montre a quoi ressemble un resultat
// d'equipe, elle ne mesure personne. Les pages le disent.
//
// Des comptes, jamais de noms : un resultat d'equipe se lit a l'echelle de
// l'equipe. lib/demo-mode/exercice-direction.test.ts garde ces regles.
import { MISSIONS } from "@/lib/missions/catalogue";
import type { MissionCase, MissionChoice } from "@/lib/missions/types";

import { CHEMIN_DIRECTION } from "./parcours-guide";

export {
  CHEMIN_CHOIX_ROLE,
  CHEMIN_CONSOLE,
  CHEMIN_DIRECTION,
} from "./parcours-guide";

export function cheminResultatEquipe(slug: string): string {
  return `${CHEMIN_DIRECTION}/${slug}/resultat`;
}

export function cheminRapportEquipe(slug: string): string {
  return `${CHEMIN_DIRECTION}/${slug}/rapport`;
}

/** L'equipe de l'exemple. Un service, pas des personnes. */
export const EQUIPE_FICTIVE = {
  organisation: "PME Démo",
  service: "Administration et comptabilité",
} as const;

type ResultatSaisi = {
  /** Personnes a qui l'exercice a ete propose. */
  invitees: number;
  /** Nombre de personnes par decision, cle = identifiant du choix. */
  parChoix: Record<string, number>;
};

// Une entree par cas de lib/missions/catalogue.ts. Un cas sans entree
// n'apparait pas dans le parcours guide.
const RESULTATS: Record<string, ResultatSaisi> = {
  "rib-fournisseur": { invitees: 14, parChoix: { a: 2, b: 3, c: 7 } },
};

export type LigneResultat = { choix: MissionChoice; nombre: number };

export type ResultatEquipe = {
  invitees: number;
  /** Personnes qui ont joue : le denominateur de tous les comptes. */
  participantes: number;
  /** Personnes qui ont choisi la decision qui tient les trois gestes. */
  reussite: number;
  /** Une ligne par decision, dans l'ordre du scenario. */
  lignes: LigneResultat[];
};

export function resultatEquipe(mission: MissionCase): ResultatEquipe | null {
  const saisi = RESULTATS[mission.slug];
  if (!saisi) return null;
  const lignes = mission.choices.map((choix) => ({
    choix,
    nombre: saisi.parChoix[choix.id] ?? 0,
  }));
  const participantes = lignes.reduce((somme, l) => somme + l.nombre, 0);
  const reussite = lignes
    .filter((l) => l.choix.outcome === "good")
    .reduce((somme, l) => somme + l.nombre, 0);
  return { invitees: saisi.invitees, participantes, reussite, lignes };
}

/** Les cas du parcours guide : ceux qui ont un resultat d'equipe ecrit. */
export function exercicesDirection(): MissionCase[] {
  return MISSIONS.filter((m) => resultatEquipe(m) !== null);
}

function personnes(n: number): string {
  return n > 1 ? `${n} personnes` : `${n} personne`;
}

/** « 7 personnes sur 12 », le denominateur toujours dit. */
export function compteSur(nombre: number, total: number): string {
  return `${personnes(nombre)} sur ${total}`;
}

/** « 7 personnes sur 12 ont choisi les trois gestes. » */
export function phraseReussite(r: ResultatEquipe): string {
  const verbe = r.reussite > 1 ? "ont choisi" : "a choisi";
  return `${compteSur(r.reussite, r.participantes)} ${verbe} les trois gestes.`;
}

/** « 12 personnes ont joué sur les 14 à qui l'exercice a été proposé. » */
export function phraseParticipation(r: ResultatEquipe): string {
  const verbe = r.participantes > 1 ? "ont joué" : "a joué";
  return `${personnes(r.participantes)} ${verbe} sur les ${r.invitees} à qui l'exercice a été proposé.`;
}
