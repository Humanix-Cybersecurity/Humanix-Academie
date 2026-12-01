// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Score de conformite global d'une organisation, et les compteurs dont il
// est fait : sieges, sieges actives, episodes termines.
//
// UNE SEULE POPULATION POUR TOUT LE CALCUL
//
//   Les sieges sont les comptes d'apprenant actifs. Une progression ne compte
//   que si elle appartient a l'un de ces comptes, et qu'elle porte sur un
//   episode attendu d'eux.
//
//   Jusqu'en decembre 2026 les sieges etaient bien les comptes d'apprenant
//   actifs, mais les progressions comptees etaient celles de TOUS les comptes
//   de l'organisation : administration, RSSI, encadrement, comptes
//   desactives. Un compte d'administration qui parcourait les modules
//   gonflait donc le score de tout le monde. Mesure sur deux sieges dont un
//   seul avait termine un episode sur quatre : le score passait de 28 a 78,
//   le verdict de « A AMELIORER » a « CORRECT », et dans l'export de preuves
//   le controle NIS2 sur la formation passait de « partiel » a « conforme »,
//   des que le compte ADMIN terminait les quatre episodes. Avec un seul siege
//   la route /api/v1/conformity-score rendait 200 sur 100.
//
//   lib/impact-kpis.ts filtrait deja ses progressions sur les sieges : c'est
//   la meme regle, posee ici une fois pour les calculs qui ne l'avaient pas.

export type ProgressionTerminee = { userId: string; episodeId: string };

/**
 * Les progressions qui comptent : celles d'un siege et, si la liste des
 * episodes attendus est donnee, sur l'un de ces episodes. Une meme personne
 * sur un meme episode ne compte qu'une fois.
 */
export function progressionsComptees<P extends ProgressionTerminee>(
  progressions: readonly P[],
  sieges: Iterable<string>,
  episodes?: Iterable<string>,
): P[] {
  const comptes = new Set(sieges);
  const attendus = episodes ? new Set(episodes) : null;
  const vues = new Set<string>();
  return progressions.filter((p) => {
    if (!comptes.has(p.userId)) return false;
    if (attendus && !attendus.has(p.episodeId)) return false;
    const cle = `${p.userId}\u0000${p.episodeId}`;
    if (vues.has(cle)) return false;
    vues.add(cle);
    return true;
  });
}

export type ScoreConformite = {
  /** De 0 a 100 : 40 % d'activation, 60 % d'episodes termines. */
  conformityScore: number;
  /** Part des sieges qui ont termine au moins un episode, en pourcentage. */
  activationRate: number;
  totalSeats: number;
  activatedSeats: number;
  completedEpisodes: number;
  /** Episodes attendus : ceux du catalogue, pour chaque siege. */
  totalEpisodes: number;
  verdict: "EXCELLENT" | "CORRECT" | "À AMÉLIORER";
};

export function calculerScoreConformite(entree: {
  /** Identifiants des comptes d'apprenant actifs. */
  sieges: readonly string[];
  /** Identifiants des episodes attendus de chaque siege. */
  episodes: readonly string[];
  /** Progressions terminees de l'organisation, tous comptes confondus. */
  terminees: readonly ProgressionTerminee[];
}): ScoreConformite {
  const totalSeats = new Set(entree.sieges).size;
  const comptees = progressionsComptees(
    entree.terminees,
    entree.sieges,
    entree.episodes,
  );
  const activatedSeats = new Set(comptees.map((p) => p.userId)).size;
  const totalEpisodes = new Set(entree.episodes).size * totalSeats;
  const activationRate =
    totalSeats === 0 ? 0 : Math.round((activatedSeats / totalSeats) * 100);
  const conformityScore = Math.round(
    activationRate * 0.4 +
      (comptees.length / Math.max(totalEpisodes, 1)) * 100 * 0.6,
  );
  return {
    conformityScore,
    activationRate,
    totalSeats,
    activatedSeats,
    completedEpisodes: comptees.length,
    totalEpisodes,
    verdict:
      conformityScore >= 80
        ? "EXCELLENT"
        : conformityScore >= 50
          ? "CORRECT"
          : "À AMÉLIORER",
  };
}
