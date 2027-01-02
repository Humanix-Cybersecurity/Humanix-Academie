// SPDX-License-Identifier: AGPL-3.0-or-later
// Parser SCIM filter v2 minimal (RFC 7644 §3.4.2.2).
// On supporte uniquement les filtres simples qu'Entra et Okta utilisent en
// pratique pour le provisioning :
//   userName eq "value"
//   externalId eq "value"
//   id eq "value"
//   active eq true
//   meta.lastModified gt "2026-05-01T00:00:00Z"
//
// Les operateurs complexes (and/or, complexAttribute[...]), bracketing, ne sont
// pas supportes ici. On renvoie null si on ne sait pas parser et l'appelant
// retournera 400 invalidFilter.

export type SimpleFilter = {
  attribute: string;
  op: "eq" | "ne" | "co" | "sw" | "ew" | "gt" | "ge" | "lt" | "le" | "pr";
  value: string | number | boolean | null;
};

const RE_SIMPLE =
  /^\s*([A-Za-z][A-Za-z0-9_.:-]*)\s+(eq|ne|co|sw|ew|gt|ge|lt|le|pr)\s*(?:"((?:[^"\\]|\\.)*)"|(true|false|null|\d+(?:\.\d+)?))?\s*$/i;

export function parseScimFilter(raw: string | null): SimpleFilter | null {
  if (!raw) return null;
  const m = RE_SIMPLE.exec(raw);
  if (!m) return null;

  const [, attribute, opRaw, strValue, primValue] = m;
  const op = opRaw.toLowerCase() as SimpleFilter["op"];

  let value: string | number | boolean | null = null;
  if (op !== "pr") {
    if (strValue !== undefined) {
      value = strValue.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else if (primValue !== undefined) {
      if (primValue === "true") value = true;
      else if (primValue === "false") value = false;
      else if (primValue === "null") value = null;
      else value = Number(primValue);
    } else {
      return null; // operateur de comparaison sans valeur -> invalide
    }
  }

  return { attribute, op, value };
}

/**
 * Ce que le filtre sait comparer : pour chaque attribut SCIM, la colonne de
 * User qui le porte, son type, et si elle peut rester vide.
 *
 * Une Map, pas un objet : un objet ordinaire repond aussi des noms que tout
 * objet herite ("constructor"), et cette table ne doit connaitre que ses
 * propres attributs.
 */
type Column = {
  field: "email" | "id" | "name" | "isActive";
  type: "string" | "boolean";
  nullable: boolean;
};

const COLUMNS: ReadonlyMap<string, Column> = new Map<string, Column>([
  ["username", { field: "email", type: "string", nullable: false }],
  ["emails.value", { field: "email", type: "string", nullable: false }],
  ["externalid", { field: "id", type: "string", nullable: false }],
  ["id", { field: "id", type: "string", nullable: false }],
  ["displayname", { field: "name", type: "string", nullable: true }],
  ["active", { field: "isActive", type: "boolean", nullable: false }],
]);

// PostgreSQL ne range pas l'octet nul dans un texte : aucune valeur de la base
// n'en porte, et une requete qui en porte un est refusee.
const NUL = "\u0000";

/**
 * La valeur telle que la colonne la compare, ou undefined si elle ne le peut
 * pas : un nombre face a un texte, un texte face a un booleen, null face a
 * une colonne toujours renseignee, un texte qui porte l'octet nul.
 */
function comparable(
  column: Column,
  value: SimpleFilter["value"],
): string | boolean | null | undefined {
  if (value === null) return column.nullable ? null : undefined;
  if (column.type === "boolean") {
    return typeof value === "boolean" ? value : undefined;
  }
  if (typeof value !== "string" || value.includes(NUL)) return undefined;
  // Les adresses sont enregistrees en minuscules (lib/scim/mapper.ts) : une
  // egalite se cherche donc en minuscules, quelle que soit la casse recue.
  return column.field === "email" ? value.trim().toLowerCase() : value;
}

/**
 * Recherche d'un texte dans un texte, a la lettre et sans casse.
 *
 * La valeur part dans un motif ILIKE, ou PostgreSQL lit "%" et "_" comme des
 * jokers et "\" comme leur echappement. Laisses tels quels, "_" trouve tous
 * les comptes et un motif qui finit par "\" est refuse : on echappe les trois.
 */
function textSearch(
  column: Column,
  operator: "contains" | "startsWith" | "endsWith",
  value: SimpleFilter["value"],
): Record<string, unknown> | null {
  if (column.type !== "string") return null;
  if (typeof value !== "string" || value.includes(NUL)) return null;
  return {
    [column.field]: {
      [operator]: value.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive",
    },
  };
}

/**
 * Traduit un filtre SCIM simple en clause Prisma where pour User.
 *
 * Retourne null si l'attribut ou l'operateur n'est pas supporte, ou si la
 * colonne ne sait pas porter la comparaison demandee : l'appelant repond
 * alors 400 invalidFilter. Tout ce qui est rendu, la base sait l'evaluer :
 * une clause qu'elle refuse ferait lever la route au lieu de la faire
 * repondre.
 */
export function filterToPrismaWhere(
  filter: SimpleFilter,
): Record<string, unknown> | null {
  const column = COLUMNS.get(filter.attribute.toLowerCase());
  if (!column) return null;
  const { field } = column;

  switch (filter.op) {
    case "eq": {
      const value = comparable(column, filter.value);
      return value === undefined ? null : { [field]: value };
    }
    case "ne": {
      const value = comparable(column, filter.value);
      return value === undefined ? null : { [field]: { not: value } };
    }
    case "co":
      return textSearch(column, "contains", filter.value);
    case "sw":
      return textSearch(column, "startsWith", filter.value);
    case "ew":
      return textSearch(column, "endsWith", filter.value);
    case "pr":
      // Un test de presence ne compare rien. Une colonne toujours renseignee
      // le passe pour chaque compte : il ne restreint pas la liste.
      return column.nullable ? { [field]: { not: null } } : {};
    default:
      return null;
  }
}
