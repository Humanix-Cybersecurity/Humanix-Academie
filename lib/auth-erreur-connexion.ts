// SPDX-License-Identifier: AGPL-3.0-or-later
// Erreur de connexion que l'ecran peut lire.
//
// Auth.js v5 ne transmet au navigateur que le TYPE d'une erreur, et seulement
// pour une courte liste de types. Une erreur ordinaire levee dans `authorize`
// (`throw new Error("MfaRequired")`) y devient « Configuration » : l'ecran
// affichait une erreur de configuration au lieu de demander le code du second
// facteur, et aucun des messages prevus (compte verrouille, trop de
// tentatives, code invalide) ne s'affichait. Seule la famille
// CredentialsSignin porte un `code` jusqu'au navigateur, dans la reponse de
// signIn.
//
// Toute erreur metier d'un fournisseur Credentials passe donc par cette
// classe. Le code est ecrit dans une URL : il nomme un etat, jamais une
// donnee.
//
// L'import vient de @auth/core, la bibliotheque que next-auth embarque, et
// non de "next-auth" : ce dernier charge next/server, que les tests ne savent
// pas resoudre. Les deux doivent rester la MEME copie, sinon `instanceof`
// echoue dans la bibliotheque et le defaut revient en silence :
// lib/auth-erreur-connexion.test.ts le verifie, et rejoue l'echange complet.
import { CredentialsSignin } from "@auth/core/errors";
import type { CodeConnexion } from "@/lib/auth-errors";

export class ErreurConnexion extends CredentialsSignin {
  constructor(code: CodeConnexion) {
    super(code);
    this.code = code;
  }
}
