// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un compte qui change d'adresse ou d'espace repart d'un lien de connexion.
//
// Un mot de passe, une clé d'accès ou un second facteur disent « c'est la
// même personne qu'hier ». Ils ne le disent plus quand l'annuaire donne au
// compte une autre adresse, ni quand le compte rejoint un autre espace sur
// la foi d'un courrier reçu à cette adresse : ce qui est alors établi, c'est
// que la personne reçoit ce courrier, rien de plus. Le compte ne garde donc
// que cela. Il se rouvre par un lien envoyé à son adresse, et la personne
// choisit de nouveau son mot de passe, sa clé d'accès et son second facteur.
//
// Les sessions déjà ouvertes se ferment de leur côté : lib/session-compte.ts.

import type { Prisma } from "@prisma/client";

type Ecriture = Pick<
  Prisma.TransactionClient,
  "user" | "webAuthnCredential" | "passwordResetToken" | "account" | "session"
>;

/**
 * Retire du compte tout ce qui permet de s'y connecter sans passer par son
 * adresse. À appeler dans l'écriture groupée qui change l'adresse ou l'espace :
 * les deux se font ensemble, ou pas du tout.
 *
 * L'obligation de second facteur posée par l'administration (`mfaForced`)
 * reste : c'est une exigence, pas un moyen de connexion.
 */
export async function retirerMoyensDeConnexion(
  tx: Ecriture,
  userId: string,
): Promise<void> {
  await tx.user.update({
    where: { id: userId },
    data: {
      passwordHash: null,
      passwordUpdatedAt: null,
      mfaSecret: null,
      mfaEnabled: false,
      mfaEnabledAt: null,
      mfaBackupCodesHash: null,
    },
  });
  await tx.webAuthnCredential.deleteMany({ where: { userId } });
  // Les jetons de réinitialisation en attente partent avec le mot de passe.
  await tx.passwordResetToken.deleteMany({ where: { userId } });
  // Identités d'un fournisseur externe liées au compte, et sessions tenues
  // en base (les sessions sont des jetons : la table reste vide, on la vide
  // quand même pour qui changerait de stratégie).
  await tx.account.deleteMany({ where: { userId } });
  await tx.session.deleteMany({ where: { userId } });
}
