// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Completion d'UNE saison par les personnes a qui elle est prescrite.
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
// QUI COMPTE
//
//   Les personnes a qui la saison est prescrite, selon la regle commune
//   (lib/catalogue/prescription.ts) : les membres des groupes choisis par
//   l'organisation, ou tout le monde si elle n'en a choisi aucun.
//
//   Parmi elles, les comptes d'apprenant ET d'encadrement actifs, comme sur
//   la matrice groupes x saisons (lib/admin/heatmap.ts) : c'est la page que
//   l'auditeur ouvre pour verifier le chiffre, et la loi vise d'abord les
//   cadres. Numerateur et denominateur portent sur les memes personnes.
//
// QUAND IL N'Y A PAS DE CHIFFRE
//
//   Saison absente du catalogue ou desactivee par l'organisation, personne a
//   former : la completion est inconnue, pas nulle. La mesure est alors « non
//   evaluee » (cf. la regle de lib/mapping-grc.ts).

import { etatPrescription } from "@/lib/catalogue/prescription";
import {
  progressionsComptees,
  type ProgressionTerminee,
} from "@/lib/conformite/score-global";
import { db } from "@/lib/db";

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
};

export function calculerSuiviSaison(entree: {
  titre: string;
  /** Identifiants des episodes publies. */
  episodes: readonly string[];
  desactivee: boolean;
  /** Groupes a qui l'organisation l'a prescrite (vide = tout le monde). */
  groupes: readonly string[];
  /** Comptes d'apprenant et d'encadrement actifs, avec leurs groupes. */
  personnes: readonly { id: string; groupes: readonly string[] }[];
  terminees: readonly ProgressionTerminee[];
}): SuiviSaison {
  const { titre, episodes, desactivee, groupes, personnes, terminees } = entree;
  const prescrites = personnes.filter(
    (p) =>
      etatPrescription({
        isMandatory: false,
        groupesSaison: groupes,
        groupesUtilisateur: new Set(p.groupes),
      }).prescrite,
  );
  const completedEpisodes = progressionsComptees(
    terminees,
    prescrites.map((p) => p.id),
    episodes,
  ).length;
  const attendus = prescrites.length * episodes.length;
  return {
    title: titre,
    active: !desactivee,
    targeted: groupes.length > 0,
    people: prescrites.length,
    episodes: episodes.length,
    completedEpisodes,
    completionRate:
      desactivee || attendus === 0 ? null : completedEpisodes / attendus,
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
        episodes: { where: { isPublished: true }, select: { id: true } },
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
        episodes: s.episodes.map((e) => e.id),
        // Sans ligne de reglage, une saison est active.
        desactivee: s.tenantConfigs.some((c) => !c.isActive),
        groupes: s.tenantGroupes.map((g) => g.groupId),
        personnes,
        terminees,
      }),
    ]),
  );
}
