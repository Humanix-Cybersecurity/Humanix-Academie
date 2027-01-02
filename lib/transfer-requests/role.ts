// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le role d'une demande de rattachement.
//
// Regle : le role d'un compte se decide dans l'espace qui l'accueille. La
// personne qui invite le choisit dans le formulaire, la demande le porte, et
// l'acceptation l'applique. Ce module dit qui peut le faire appliquer, et
// comment le nommer a la personne invitee (page de confirmation, courriel).

import type { Role } from "@prisma/client";
import { canAssignRole } from "@/lib/role-hierarchy";

/**
 * Libelles des roles, les memes que ceux du formulaire d'invitation et de la
 * table des utilisateurs : la personne invitee lit le mot que la personne qui
 * l'invite a choisi.
 */
const LIBELLES: Record<Role, string> = {
  LEARNER: "Apprenant",
  MANAGER: "Manager",
  RSSI: "RSSI",
  ADMIN: "Admin",
  SUPERADMIN: "Super-Admin",
};

export function libelleRole(role: Role): string {
  return LIBELLES[role] ?? role;
}

/** Roles qui ouvrent les operations d'administration (cf. requireAdmin). */
const ROLES_QUI_INVITENT: readonly Role[] = ["RSSI", "ADMIN", "SUPERADMIN"];

/**
 * La personne a l'origine de la demande peut-elle, AUJOURD'HUI, faire
 * attribuer ce role dans son espace ?
 *
 * Le role a ete verifie le jour de la demande, mais une demande vit sept
 * jours : entre-temps le compte qui l'a lancee peut avoir ete suspendu,
 * retrograde ou avoir quitte l'espace. On rejoue donc la regle de
 * l'invitation au moment d'appliquer.
 *
 * @param roleDemandeur role effectif du demandeur dans l'espace de la
 *        demande (getEffectiveRole), null s'il n'y a plus acces.
 */
export function peutEncoreAttribuer(
  roleDemandeur: Role | null,
  role: Role,
): boolean {
  if (!roleDemandeur) return false;
  if (!ROLES_QUI_INVITENT.includes(roleDemandeur)) return false;
  return canAssignRole(roleDemandeur, role);
}
