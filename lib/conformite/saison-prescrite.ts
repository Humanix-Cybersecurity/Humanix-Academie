// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Completion d'UNE saison, ou de quelques-uns de ses modules, par le public que
// vise un controle de la grille (lib/mapping-grc.ts).
//
// POURQUOI UN INDICATEUR A PART
//
//   `completion_rate` mesure tout le catalogue, sur les comptes d'apprenant.
//   Il ne prouve rien d'une obligation qui vise une formation precise et un
//   public precis. C'est le cas de l'article 17 de la loi Sapin II, qui impose
//   un dispositif de formation « destine aux cadres et aux personnels les plus
//   exposes aux risques de corruption et de trafic d'influence ».
//
//   L'indicateur calcule ici est celui que recommande l'Agence francaise
//   anticorruption : « taux de couverture de la formation au regard du public
//   vise » (avis NOR ECOZ2035293V, paragraphe 199).
//
//   Jusqu'en decembre 2026, seize controles ANSSI, RGPD et NIST annoncaient
//   eux aussi une saison ou un public precis. Leur filtre n'etait lu par
//   personne : ils affichaient le taux de tout le catalogue.
//
// QUI COMPTE : DEUX PUBLICS, DEUX SOURCES
//
//   `saison_prescrite` : la mesure vise un public precis (cadres, equipe qui
//   administre le SI, ressources humaines). Comptent les personnes a qui la
//   saison est prescrite, selon la regle commune
//   (lib/catalogue/prescription.ts) : les membres des groupes choisis par
//   l'organisation, ou tout le monde si elle n'en a choisi aucun.
//
//   `saison_tous` : la mesure vise tous les utilisateurs (mots de passe,
//   Wi-Fi, supports amovibles). Tout le monde compte, MEME si la saison n'est
//   prescrite qu'a certains groupes. Sinon, la prescrire a trois personnes
//   suffirait a declarer la mesure couverte pour deux cents.
//
//   Dans les deux cas, les comptes d'apprenant ET d'encadrement actifs, comme
//   sur la matrice groupes x saisons et sa ligne « Tous »
//   (lib/admin/heatmap.ts) : c'est la page que l'auditeur ouvre pour verifier
//   le chiffre. Numerateur et denominateur portent sur les memes personnes.
//
// QUAND IL N'Y A PAS DE CHIFFRE
//
//   Saison absente du catalogue ou desactivee par l'organisation, module
//   demande qui n'y est pas, personne a former : la completion est inconnue,
//   pas nulle. La mesure est alors « non evaluee » (cf. la regle de
//   lib/mapping-grc.ts).

import { etatPrescription } from "@/lib/catalogue/prescription";
import {
  progressionsComptees,
  type ProgressionTerminee,
} from "@/lib/conformite/score-global";
import { db } from "@/lib/db";
import type { ArtifactSource } from "@/lib/mapping-grc";

/** Combien de personnes ont termine un module. */
type ModuleTermine = {
  /** Parmi celles a qui la saison est prescrite. */
  prescribed: number;
  /** Dans toute l'organisation. */
  everyone: number;
};

export type SuiviSaison = {
  title: string;
  /** Faux si l'organisation l'a desactivee dans ses modules. */
  active: boolean;
  /** Vrai si elle est prescrite a des groupes, faux si elle l'est a tous. */
  targeted: boolean;
  /** Personnes a qui elle est prescrite. */
  people: number;
  /** Modules publies de la saison. */
  episodes: number;
  /** Modules termines par ces personnes, chacun compte une fois par personne. */
  completedEpisodes: number;
  /** De 0 a 1, ou null quand il n'y a rien a mesurer. */
  completionRate: number | null;
  /** Personnes a former de toute l'organisation, prescription ou pas. */
  everyone: number;
  /** Les modules publies, par slug. */
  modules: Record<string, ModuleTermine>;
};

const taux = (active: boolean, termines: number, attendus: number) =>
  !active || attendus === 0 ? null : termines / attendus;

export function calculerSuiviSaison(entree: {
  titre: string;
  /** Episodes publies. */
  episodes: readonly { id: string; slug: string }[];
  desactivee: boolean;
  /** Groupes a qui l'organisation l'a prescrite (vide = tout le monde). */
  groupes: readonly string[];
  /** Comptes d'apprenant et d'encadrement actifs, avec leurs groupes. */
  personnes: readonly { id: string; groupes: readonly string[] }[];
  terminees: readonly ProgressionTerminee[];
}): SuiviSaison {
  const { titre, episodes, desactivee, groupes, personnes, terminees } = entree;
  const prescrites = new Set(
    personnes
      .filter(
        (p) =>
          etatPrescription({
            isMandatory: false,
            groupesSaison: groupes,
            groupesUtilisateur: new Set(p.groupes),
          }).prescrite,
      )
      .map((p) => p.id),
  );
  const comptees = progressionsComptees(
    terminees,
    personnes.map((p) => p.id),
    episodes.map((e) => e.id),
  );
  const desPrescrites = comptees.filter((p) => prescrites.has(p.userId));
  const sur = (id: string, liste: readonly ProgressionTerminee[]) =>
    liste.filter((p) => p.episodeId === id).length;
  return {
    title: titre,
    active: !desactivee,
    targeted: groupes.length > 0,
    people: prescrites.size,
    episodes: episodes.length,
    completedEpisodes: desPrescrites.length,
    completionRate: taux(
      !desactivee,
      desPrescrites.length,
      prescrites.size * episodes.length,
    ),
    everyone: personnes.length,
    modules: Object.fromEntries(
      episodes.map((e) => [
        e.slug,
        { prescribed: sur(e.id, desPrescrites), everyone: sur(e.id, comptees) },
      ]),
    ),
  };
}

/** Les modules qu'un indicateur nomme. Aucun : il porte sur toute la saison. */
export function modulesNommes(indicateur: ArtifactSource): string[] {
  const liste = indicateur.filter?.modules;
  return liste === undefined ? [] : String(liste).split(",");
}

/** Ce que mesure un indicateur de saison, et sur qui. */
export type MesureSaison = {
  people: number;
  /** Modules attendus de chaque personne. */
  modules: number;
  completed: number;
  /** De 0 a 1, ou null quand il n'y a rien a mesurer. */
  rate: number | null;
};

/**
 * Lit un indicateur « saison_prescrite » ou « saison_tous » dans le suivi de sa
 * saison. Un module nomme mais absent de la saison rend la mesure inconnue : la
 * juger sur les autres laisserait croire qu'ils suffisent.
 */
export function mesurerSaison(
  indicateur: ArtifactSource,
  suivi: SuiviSaison,
): MesureSaison {
  const tous = indicateur.source === "saison_tous";
  const people = tous ? suivi.everyone : suivi.people;
  const nommes = modulesNommes(indicateur);
  const presents = nommes.every((m) => suivi.modules[m])
    ? Object.entries(suivi.modules).filter(
        ([slug]) => nommes.length === 0 || nommes.includes(slug),
      )
    : [];
  const completed = presents.reduce(
    (n, [, m]) => n + (tous ? m.everyone : m.prescribed),
    0,
  );
  return {
    people,
    modules: presents.length,
    completed,
    rate: taux(suivi.active, completed, people * presents.length),
  };
}

/**
 * Le suivi des saisons demandees, par slug. Une saison absente du catalogue
 * de l'organisation n'a pas d'entree.
 */
export async function chargerSuiviSaisons(
  tenantId: string,
  slugs: readonly string[],
): Promise<Record<string, SuiviSaison>> {
  if (slugs.length === 0) return {};
  const [saisons, comptes, terminees] = await Promise.all([
    db.saison.findMany({
      where: {
        slug: { in: [...slugs] },
        isPublished: true,
        OR: [{ tenantId: null }, { tenantId }],
      },
      select: {
        slug: true,
        title: true,
        episodes: {
          where: { isPublished: true },
          select: { id: true, slug: true },
        },
        tenantConfigs: { where: { tenantId }, select: { isActive: true } },
        tenantGroupes: { where: { tenantId }, select: { groupId: true } },
      },
    }),
    db.user.findMany({
      where: {
        tenantId,
        isActive: true,
        role: { in: ["LEARNER", "MANAGER"] },
      },
      select: { id: true, groups: { select: { groupId: true } } },
    }),
    db.progress.findMany({
      where: {
        tenantId,
        status: "COMPLETED",
        saison: { slug: { in: [...slugs] } },
      },
      select: { userId: true, episodeId: true },
    }),
  ]);
  const personnes = comptes.map((c) => ({
    id: c.id,
    groupes: c.groups.map((g) => g.groupId),
  }));
  return Object.fromEntries(
    saisons.map((s) => [
      s.slug,
      calculerSuiviSaison({
        titre: s.title,
        episodes: s.episodes,
        // Sans ligne de reglage, une saison est active.
        desactivee: s.tenantConfigs.some((c) => !c.isActive),
        groupes: s.tenantGroupes.map((g) => g.groupId),
        personnes,
        terminees,
      }),
    ]),
  );
}
