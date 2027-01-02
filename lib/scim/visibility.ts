// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les comptes qu'un annuaire voit par SCIM.
//
// Un compte que la purge de rétention a anonymisé (lib/data-retention.ts)
// n'existe plus pour l'annuaire. Sa ligne reste en base, pour que les parcours
// agrégés gardent leur attache, mais elle ne désigne plus personne : un
// annuaire n'a ni à la lire, ni à lui rendre un nom et une adresse, ni à la
// réactiver, ni à la supprimer.
//
// C'est le cas que prévoit la RFC 7644, section 3.6, pour une ressource
// supprimée que le service conserve : toute opération qui la vise répond 404
// et elle est absente des résultats de recherche.
//
// La règle tient dans un filtre de lecture, posé ici et nulle part ailleurs.
// Toute lecture de comptes d'une route SCIM passe par `scimVisibleUsers` : la
// lecture par identifiant (GET, PUT, PATCH, DELETE), la liste et les membres
// des groupes. Un compte que ce filtre écarte est, pour la route, un compte
// introuvable : même réponse que pour un identifiant inconnu, rien au journal.
//
// La création ne passe pas par ce filtre : son contrôle d'unicité porte sur
// toute la plateforme, et l'adresse d'une personne dont le compte a été
// anonymisé est libre.
//
// app/scim/v2/ancien-compte.test.ts joue les routes sur cette règle et lit
// leurs sources pour vérifier qu'aucune lecture de comptes ne l'évite.

import type { Prisma } from "@prisma/client";

// La fin d'adresse qu'écrit la purge. lib/data-retention.ts ne l'exporte pas :
// le test tient ce filtre d'accord avec `isAnonymizedEmail`, adresse par
// adresse.
const ANONYMIZED_SUFFIX = "@anonymized.local";

/**
 * Les comptes d'un espace que SCIM voit, restreints par `among`.
 *
 * Le périmètre l'emporte sur `among` : ce qu'un annuaire demande porte sur
 * l'identifiant, l'adresse, le nom ou l'état d'un compte, jamais sur l'espace
 * ni sur l'anonymisation.
 */
export function scimVisibleUsers(
  tenantId: string,
  among: Prisma.UserWhereInput = {},
): Prisma.UserWhereInput {
  return {
    ...among,
    tenantId,
    NOT: { email: { endsWith: ANONYMIZED_SUFFIX } },
  };
}
