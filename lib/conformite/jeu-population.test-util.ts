// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Jeu de donnees partage par les tests des calculs de conformite : deux
// comptes d'apprenant actifs, quatre episodes, un seul episode termine. On y
// ajoute a la demande ce qui gonflait les chiffres : un compte
// d'administration, ou un compte d'apprenant desactive, qui a tout termine.
//
// Ce n'est pas un fichier de test (pas de suffixe .test.ts) : il ne contient
// que des donnees.

export const EPISODES = ["e1", "e2", "e3", "e4"];

export type Compte = {
  id: string;
  tenantId: string;
  role: string;
  isActive: boolean;
  name: string | null;
  email: string;
  service: string | null;
  riskScore: number;
};

export function compte(id: string, role = "LEARNER", isActive = true): Compte {
  return {
    id,
    tenantId: "t1",
    role,
    isActive,
    name: `Personne ${id}`,
    email: `${id}@essai.example`,
    service: "Comptabilité",
    riskScore: 50,
  };
}

export function terminee(user: Compte, episodeId: string) {
  return {
    id: `${user.id}-${episodeId}`,
    tenantId: user.tenantId,
    userId: user.id,
    user,
    episodeId,
    saisonId: "s1",
    status: "COMPLETED",
    score: 100,
    quizScorePct: 80,
    bestQuizScorePct: 80,
    completedAt: new Date("2026-11-02T09:00:00.000Z"),
    episode: { id: episodeId, title: episodeId },
    saison: { id: "s1", title: "Saison" },
  };
}

/** Filtre d'egalite, celui dont ces calculs dependent dans leurs requetes. */
export function garde(
  ligne: Record<string, unknown>,
  where: Record<string, unknown> = {},
): boolean {
  return Object.entries(where).every(([cle, v]) => {
    if (v !== null && typeof v === "object") {
      const c = v as { in?: unknown[] };
      return Array.isArray(c.in) ? c.in.includes(ligne[cle]) : true;
    }
    return !(cle in ligne) || ligne[cle] === v;
  });
}
