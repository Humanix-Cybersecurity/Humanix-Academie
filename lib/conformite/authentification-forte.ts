// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Quels comptes ont une authentification forte ?
//
// Le guide d'hygiene informatique de l'ANSSI la definit par DEUX facteurs
// differents, parmi ce que je sais, ce que je possede et ce que je suis. Deux
// facons d'y arriver dans Humanix :
//
//   - un mot de passe et un code TOTP : ce que je sais, ce que je possede ;
//   - une cle d'acces (WebAuthn) qui verifie la personne, par un code ou une
//     empreinte. Une cle qu'il suffit de toucher n'apporte qu'un facteur.
//
// Un code TOTP sans mot de passe ne compte pas, et c'est voulu. Le code est
// bien demande a la connexion, apres un lien recu par e-mail ou un compte
// externe comme apres un mot de passe (lib/mfa/step-up.ts). Mais le lien et
// le code se possedent tous les deux : ce ne sont pas deux facteurs
// differents. Et un compte externe a une protection que Humanix ne voit pas.
// La regle compte au plus juste, jamais un compte de trop.
//
// Une seule regle, pour l'indicateur de la grille de conformite
// (lib/grc-metrics.ts) et pour la page /admin/utilisateurs, ou l'on verifie le
// chiffre.

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export const AUTHENTIFICATION_FORTE = {
  OR: [
    { mfaEnabled: true, passwordHash: { not: null } },
    { webauthnCredentials: { some: { userVerified: true } } },
  ],
} satisfies Prisma.UserWhereInput;

/** Sur tous les comptes actifs de l'organisation, administration comprise. */
export type SuiviAuthentificationForte = {
  activeAccounts: number;
  strongAccounts: number;
  rate: number | null; // 0-1, null sans compte actif
};

export async function chargerAuthentificationForte(
  tenantId: string,
): Promise<SuiviAuthentificationForte> {
  const actifs = { tenantId, isActive: true };
  const [activeAccounts, strongAccounts] = await Promise.all([
    db.user.count({ where: actifs }),
    db.user.count({ where: { ...actifs, ...AUTHENTIFICATION_FORTE } }),
  ]);
  return {
    activeAccounts,
    strongAccounts,
    rate: activeAccounts === 0 ? null : strongAccounts / activeAccounts,
  };
}
