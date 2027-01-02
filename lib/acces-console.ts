// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Accès aux deux consoles : /admin (l'espace courant) et /superadmin (tous
// les espaces).
//
// RÈGLE : chaque page de ces deux arbres appelle sa garde en première
// instruction, avant toute lecture. Le gabarit l'appelle aussi, pour ses
// propres lectures, mais il ne garde pas les pages : Next ne rejoue pas un
// gabarit à chaque navigation, et sa documentation demande de contrôler
// l'accès au plus près de la lecture. Le test lib/acces-console.test.ts
// refuse toute page de ces arbres qui ne commence pas par sa garde.
//
// CONSOLE DE LA PLATEFORME : la règle vaut aussi pour ses actions serveur et
// pour ses routes. Une action se déclenche sans que sa page soit rendue, une
// route ne passe par aucune page : chacune appelle `exigerSuperAdmin()` en
// première instruction et répond comme la page. Sans session, sans clé de
// sécurité enregistrée ou sans preuve de clé récente, elle renvoie vers la
// présentation de la clé et ne lit ni n'écrit rien ; la saisie en cours est
// à refaire une fois la clé présentée. Le même test lit ces fichiers.
//
// `cache` : le gabarit et la page partagent un seul contrôle par requête.

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/lib/auth";
import {
  getCurrentTenantAccess,
  type CurrentTenantAccess,
} from "@/lib/current-tenant";
import { db } from "@/lib/db";
import { verifyFreshAuth, WEBAUTHN_FRESH_COOKIE } from "@/lib/webauthn";

/** Rôles qui ouvrent la console d'un espace. */
export const ROLES_ADMINISTRATION = [
  "MANAGER",
  "RSSI",
  "ADMIN",
  "SUPERADMIN",
] as const;

export type RoleAdministration = (typeof ROLES_ADMINISTRATION)[number];

function estRoleAdministration(role: unknown): role is RoleAdministration {
  return (ROLES_ADMINISTRATION as readonly unknown[]).includes(role);
}

/** Où renvoyer une session qui n'a pas la preuve de clé du super-admin. */
const VERS_LA_CLE = "/connexion?step-up=1&next=/superadmin";

export type AccesAdministration = {
  session: Session;
  /** Rôle d'origine, celui de la session. */
  role: RoleAdministration;
  acces: CurrentTenantAccess;
  /** Espace administré : celui du sous-domaine, sinon l'espace d'origine. */
  tenantId: string;
  /** Vrai quand l'espace administré n'est pas l'espace d'origine. */
  horsEspaceOrigine: boolean;
};

/**
 * Console d'un espace. Renvoie l'accès, ou redirige : vers la connexion
 * sans session, vers l'apprentissage sans rôle d'administration, vers
 * l'espace d'origine quand le sous-domaine désigne un espace sans accès.
 */
export const exigerAdministration = cache(
  async (): Promise<AccesAdministration> => {
    const session = await auth();
    if (!session?.user) redirect("/connexion");
    const role = session.user.role;
    if (!estRoleAdministration(role)) redirect("/apprendre");

    // L'espace visé est celui du sous-domaine (accès externe, gestion
    // déléguée ou SUPERADMIN), sinon l'espace d'origine. Sans accès à
    // l'espace du sous-domaine, on renvoie vers l'hôte de l'espace d'origine
    // plutôt que d'afficher l'administration de l'origine sous le nom d'un
    // autre.
    const acces = await getCurrentTenantAccess();
    if (!acces) redirect("/connexion");
    if (acces.status === "mismatch") {
      redirect(acces.redirectTo ?? "/apprendre");
    }
    // Un accès externe de rang inférieur au rôle d'origine n'ouvre pas
    // l'administration : les pages vérifient encore le rôle d'origine, et
    // lui accorderaient dans l'espace visé un pouvoir que l'accès ne donne
    // pas.
    if (acces.status === "downgraded") redirect("/apprendre");
    const horsEspaceOrigine = acces.status === "cross";
    if (horsEspaceOrigine && !estRoleAdministration(acces.role)) {
      redirect("/apprendre");
    }
    return {
      session,
      role,
      acces,
      tenantId: acces.tenantId,
      horsEspaceOrigine,
    };
  },
);

export type AccesSuperAdmin = {
  session: Session;
  userId: string;
};

/**
 * Console de la plateforme : ses pages, ses actions serveur et ses routes.
 * Renvoie l'accès, ou redirige : il faut une session SUPERADMIN, au moins
 * une clé de sécurité enregistrée et une preuve de clé récente.
 */
export const exigerSuperAdmin = cache(async (): Promise<AccesSuperAdmin> => {
  const session = await auth();
  if (!session?.user) redirect(VERS_LA_CLE);
  const role = session.user.role;
  if (role !== "SUPERADMIN") {
    // Un rôle d'administration métier retourne à sa console.
    redirect(
      role === "ADMIN" || role === "MANAGER" || role === "RSSI"
        ? "/admin"
        : "/apprendre",
    );
  }
  const userId = session.user.id;
  if (typeof userId !== "string" || userId === "") redirect(VERS_LA_CLE);

  // Sans clé enregistrée, on envoie en enregistrer une.
  const cles = await db.webAuthnCredential.count({ where: { userId } });
  if (cles === 0) redirect("/profil/securite?force-webauthn=1");

  const preuve = (await cookies()).get(WEBAUTHN_FRESH_COOKIE)?.value;
  if (!preuve || !verifyFreshAuth(preuve, userId)) redirect(VERS_LA_CLE);

  return { session, userId };
});
