// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que la base sait ranger dans un texte, et ce qu'elle refuse.
//
// Deux textes ne se rangent pas :
//   - celui qui porte l'octet nul : PostgreSQL ne le range pas dans un texte ;
//   - celui qui porte une demi-paire de substitution, c'est-à-dire une moitié
//     de paire UTF-16 sans l'autre : ce n'est pas du texte Unicode, et le
//     client de base refuse de l'envoyer (cf. lib/emoji.ts, qui l'a rencontré).
//
// Aucun compte ne porte donc un tel texte. Un identifiant qui en porte un
// n'est celui d'aucun compte, et une écriture qui en porte un ne peut pas être
// faite : le savoir avant d'interroger la base, c'est répondre 404 ou 400 au
// lieu de laisser la requête échouer.
//
// Ces textes arrivent par les voies ordinaires du protocole : JSON écrit
// l'octet nul "\u0000" et une demi-paire "\ud800", et les lit sans broncher ;
// un chemin d'URL écrit l'octet nul "%00".

const NUL = "\u0000";

/** Vrai si la base sait ranger ce texte. */
export function isStorableText(text: string): boolean {
  return !text.includes(NUL) && text.isWellFormed();
}

/**
 * Vrai si un des textes de `record` ne peut pas être rangé. Les valeurs qui ne
 * sont pas des textes (booléens, null) ne sont pas regardées : ce sont les
 * champs d'une écriture, pas une arborescence.
 */
export function hasUnstorableText(record: Record<string, unknown>): boolean {
  return Object.values(record).some(
    (value) => typeof value === "string" && !isStorableText(value),
  );
}
