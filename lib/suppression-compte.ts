// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Supprimer un compte : une seule porte.
//
// Supprimer la ligne du compte emporte en cascade ce qui lui est rattaché :
// parcours, sessions, clés d'accès, groupes. Ce que le schéma ne fait que
// détacher se retire ici, dans la même écriture : les lignes des listes de
// destinataires, qui gardent sinon l'adresse et le nom de la personne.
//
// Tout code qui supprime un compte passe par `supprimerCompte`.
// lib/suppression-compte.test.ts lit les sources pour le vérifier.

import { db } from "@/lib/db";
import { retirerDesListes } from "@/lib/phishing/listes-destinataires";

/**
 * Supprime le compte et ce qui le désigne encore hors de la cascade. Tout ou
 * rien : si la suppression échoue, les listes ne sont pas touchées.
 *
 * Les contrôles d'accès (espace, rang, confirmation) restent à l'appelant.
 * Un compte introuvable lève l'erreur de Prisma, comme le faisait la
 * suppression directe.
 */
export async function supprimerCompte(userId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    // L'adresse et l'espace se lisent ici, pas dans la session de l'appelant :
    // ce sont ceux du compte au moment où il disparaît.
    const compte = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, tenantId: true },
    });
    await retirerDesListes(tx, compte);
    await tx.user.delete({ where: { id: compte.id } });
  });
}
