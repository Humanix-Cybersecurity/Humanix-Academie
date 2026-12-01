// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Portees d'une cle d'API (colonne ApiKey.scopes).
//
// Regle : toute cle valide LIT les donnees de son organisation. ECRIRE par
// SCIM (creer, modifier, suspendre ou supprimer un compte, lui donner un
// role jusqu'a ADMIN) demande la portee "scim", ecrite en toutes lettres
// dans la cle. Une portee inconnue ne donne rien : ni "write", ni "*".
//
// La portee se decide a la creation de la cle, cote serveur, selon le role
// de la personne qui la cree (app/admin/api-keys/actions.ts) : seul un
// compte ADMIN ou SUPERADMIN cree une cle qui ecrit par SCIM.
//
// Ce module n'importe rien : la console (composant client) s'en sert aussi.

export const SCOPE_READ = "read";
export const SCOPE_SCIM = "scim";

export const KNOWN_SCOPES = [SCOPE_READ, SCOPE_SCIM] as const;
export type ApiScope = (typeof KNOWN_SCOPES)[number];

/**
 * Lit la colonne `scopes`. Rend toujours "read" (toute cle lit), puis les
 * portees connues presentes, dans l'ordre de KNOWN_SCOPES.
 */
export function parseScopes(raw: string | null | undefined): ApiScope[] {
  const present = new Set(
    (raw ?? "")
      .split(/[\s,]+/)
      .map((mot) => mot.trim().toLowerCase())
      .filter(Boolean),
  );
  return KNOWN_SCOPES.filter(
    (scope) => scope === SCOPE_READ || present.has(scope),
  );
}

/** Forme canonique, celle qui s'ecrit en base : "read" ou "read,scim". */
export function formatScopes(scopes: readonly ApiScope[]): string {
  return KNOWN_SCOPES.filter(
    (scope) => scope === SCOPE_READ || scopes.includes(scope),
  ).join(",");
}

/** Portees d'une cle a sa creation : lecture, sauf demande explicite. */
export function scopesOfNewKey(options: { scim: boolean }): string {
  return formatScopes(options.scim ? [SCOPE_READ, SCOPE_SCIM] : [SCOPE_READ]);
}

/**
 * Qui peut creer une cle qui ecrit par SCIM : ADMIN et SUPERADMIN. Une telle
 * cle donne un role jusqu'a ADMIN ; un RSSI qui en creerait une se donnerait
 * un rang qu'il n'a pas (lib/role-hierarchy.ts). Regle unique : l'action
 * serveur l'applique, la console s'en sert pour afficher la case.
 */
export function roleCanCreateScimKey(role: string | null | undefined): boolean {
  return role === "ADMIN" || role === "SUPERADMIN";
}

/** Libelle affiche dans la console pour une valeur de la colonne. */
export function scopesLabel(raw: string | null | undefined): string {
  return parseScopes(raw).includes(SCOPE_SCIM)
    ? "Lecture et écriture SCIM"
    : "Lecture";
}
