// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une session vaut pour l'adresse et l'espace où elle a été ouverte.
//
// Le rappel `jwt` de lib/auth.ts relit le compte à chaque requête. Le rôle
// et le nom se mettent à jour dans le jeton : c'est le même compte, tenu par
// la même personne. L'adresse et l'espace, non : quand l'un des deux a
// changé depuis la connexion, rien ne dit que la personne qui tient ce jeton
// est encore celle à qui le compte appartient. La session se ferme, et le
// compte se rouvre par les moyens de connexion qu'il a maintenant
// (cf. lib/moyens-de-connexion.ts).

type Jeton = { tenantId?: unknown; email?: unknown };
type Compte = { tenantId: string; email: string };

function adresse(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() !== ""
    ? valeur.trim().toLowerCase()
    : null;
}

/**
 * Le jeton a-t-il été ouvert pour ce compte tel qu'il est aujourd'hui ?
 *
 * L'adresse se compare sans casse ni espaces : la réécrire en minuscules
 * n'est pas la changer. Un jeton qui ne porte ni adresse ni espace n'a pas
 * été ouvert par une connexion de ce produit : il ne suit rien.
 */
export function sessionSuitLeCompte(jeton: Jeton, compte: Compte): boolean {
  if (typeof jeton.tenantId !== "string" || jeton.tenantId === "") return false;
  if (jeton.tenantId !== compte.tenantId) return false;
  const ouverte = adresse(jeton.email);
  return ouverte !== null && ouverte === adresse(compte.email);
}
