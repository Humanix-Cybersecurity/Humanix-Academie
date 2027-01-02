// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Listes de destinataires des simulations : retirer une personne.
//
// Une ligne de liste porte en clair l'adresse, le nom et le service lus dans
// le fichier importé. Elle est reliée à un compte quand l'adresse importée
// était celle d'un compte de l'espace. Quand ce compte disparaît, le schéma
// détache la ligne (`onDelete: SetNull`), il ne la supprime pas : sans ce
// retrait, l'adresse et le nom d'une personne effacée restent dans les listes
// de son espace.

import type { Prisma } from "@prisma/client";

/** Ce qu'il faut connaître d'un compte pour retrouver ses lignes. */
export type CompteDesListes = { id: string; email: string; tenantId: string };

/**
 * Les lignes de liste qui désignent ce compte :
 *  - celles qui lui sont reliées, où qu'elles soient : l'adresse qu'elles
 *    portent peut être une ancienne adresse du compte ;
 *  - celles qui portent son adresse dans les listes de son espace, sans égard
 *    à la casse : une ligne importée avant la création du compte n'est jamais
 *    reliée après coup.
 *
 * Une liste retirée de la console garde ses lignes : elle est concernée comme
 * les autres. Une ligne non reliée d'un autre espace ne l'est pas : cet
 * espace l'a importée lui-même, elle ne dit rien de ce compte.
 */
export function lignesDuCompte(
  compte: CompteDesListes,
): Prisma.PhishingRecipientListEntryWhereInput {
  return {
    OR: [
      { userId: compte.id },
      {
        email: { equals: compte.email, mode: "insensitive" },
        list: { tenantId: compte.tenantId },
      },
    ],
  };
}

/**
 * Retire le compte des listes de destinataires et rend le nombre de lignes
 * retirées. À appeler dans l'écriture groupée qui supprime le compte, AVANT
 * la suppression : après elle le lien a disparu, et une ligne qui porte une
 * ancienne adresse ne se retrouve plus.
 */
export async function retirerDesListes(
  tx: Pick<Prisma.TransactionClient, "phishingRecipientListEntry">,
  compte: CompteDesListes,
): Promise<number> {
  const { count } = await tx.phishingRecipientListEntry.deleteMany({
    where: lignesDuCompte(compte),
  });
  return count;
}
