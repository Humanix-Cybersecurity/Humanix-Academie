// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests du parser SCIM filter v2 (RFC 7644 §3.4.2.2).
// Critique : un parser permissif = filter injection sur la BDD via SCIM.

import { describe, it, expect } from "vitest";
import { parseScimFilter, filterToPrismaWhere } from "./filter";

describe("parseScimFilter", () => {
  it("parse 'userName eq \"alice@x.fr\"'", () => {
    const f = parseScimFilter('userName eq "alice@x.fr"');
    expect(f).toEqual({
      attribute: "userName",
      op: "eq",
      value: "alice@x.fr",
    });
  });

  it("parse 'active eq true' (booléen)", () => {
    const f = parseScimFilter("active eq true");
    expect(f?.value).toBe(true);
    expect(typeof f?.value).toBe("boolean");
  });

  it("parse 'active eq false'", () => {
    const f = parseScimFilter("active eq false");
    expect(f?.value).toBe(false);
  });

  it("parse les nombres", () => {
    const f = parseScimFilter("age eq 42");
    expect(f?.value).toBe(42);
    expect(typeof f?.value).toBe("number");
  });

  it("parse 'pr' (presence) sans valeur", () => {
    const f = parseScimFilter("title pr");
    expect(f?.op).toBe("pr");
    expect(f?.value).toBe(null);
  });

  it("supporte tous les opérateurs RFC 7644", () => {
    expect(parseScimFilter('a eq "x"')?.op).toBe("eq");
    expect(parseScimFilter('a ne "x"')?.op).toBe("ne");
    expect(parseScimFilter('a co "x"')?.op).toBe("co");
    expect(parseScimFilter('a sw "x"')?.op).toBe("sw");
    expect(parseScimFilter('a ew "x"')?.op).toBe("ew");
    expect(parseScimFilter('a gt "2026-01-01"')?.op).toBe("gt");
    expect(parseScimFilter('a ge "2026-01-01"')?.op).toBe("ge");
    expect(parseScimFilter('a lt "2026-01-01"')?.op).toBe("lt");
    expect(parseScimFilter('a le "2026-01-01"')?.op).toBe("le");
  });

  it("normalise les opérateurs en minuscules (case-insensitive)", () => {
    expect(parseScimFilter('userName EQ "x"')?.op).toBe("eq");
    expect(parseScimFilter('userName Eq "x"')?.op).toBe("eq");
  });

  it("retourne null pour input vide ou null", () => {
    expect(parseScimFilter(null)).toBe(null);
    expect(parseScimFilter("")).toBe(null);
    expect(parseScimFilter("   ")).toBe(null);
  });

  it("retourne null pour syntaxe invalide", () => {
    expect(parseScimFilter("invalid")).toBe(null);
    expect(parseScimFilter("userName == 'x'")).toBe(null); // wrong op
    expect(parseScimFilter("userName eq")).toBe(null); // missing value
  });

  it("ne supporte pas les filtres composés and/or (refus volontaire)", () => {
    expect(parseScimFilter('userName eq "a" and active eq true')).toBe(null);
    expect(parseScimFilter('a eq "x" or b eq "y"')).toBe(null);
  });

  it("gère les guillemets échappés dans la valeur", () => {
    const f = parseScimFilter('userName eq "alice \\"the boss\\" smith"');
    expect(f?.value).toBe('alice "the boss" smith');
  });

  it("supporte les attributs avec points (meta.lastModified)", () => {
    const f = parseScimFilter('meta.lastModified gt "2026-01-01T00:00:00Z"');
    expect(f?.attribute).toBe("meta.lastModified");
    expect(f?.op).toBe("gt");
  });

  it("supporte les attributs avec deux-points (extension URN)", () => {
    const f = parseScimFilter(
      'urn:humanix:scim:schemas:extension:User:1.0:role eq "ADMIN"',
    );
    expect(f?.attribute).toContain("humanix");
    expect(f?.value).toBe("ADMIN");
  });
});

describe("filterToPrismaWhere", () => {
  it("mappe userName → email", () => {
    const where = filterToPrismaWhere({
      attribute: "userName",
      op: "eq",
      value: "x@y.fr",
    });
    expect(where).toEqual({ email: "x@y.fr" });
  });

  it("mappe id → id (passthrough)", () => {
    const where = filterToPrismaWhere({
      attribute: "id",
      op: "eq",
      value: "user_42",
    });
    expect(where).toEqual({ id: "user_42" });
  });

  it("mappe active → isActive", () => {
    const where = filterToPrismaWhere({
      attribute: "active",
      op: "eq",
      value: true,
    });
    expect(where).toEqual({ isActive: true });
  });

  it("mappe displayName → name", () => {
    const where = filterToPrismaWhere({
      attribute: "displayName",
      op: "eq",
      value: "Alice",
    });
    expect(where).toEqual({ name: "Alice" });
  });

  it("op 'co' (contains) génère un Prisma contains insensitive", () => {
    const where = filterToPrismaWhere({
      attribute: "userName",
      op: "co",
      value: "@humanix",
    });
    expect(where).toEqual({
      email: { contains: "@humanix", mode: "insensitive" },
    });
  });

  it("op 'sw' (starts with) génère un Prisma startsWith insensitive", () => {
    const where = filterToPrismaWhere({
      attribute: "userName",
      op: "sw",
      value: "alice",
    });
    expect(where).toEqual({
      email: { startsWith: "alice", mode: "insensitive" },
    });
  });

  it("op 'ne' génère un Prisma not", () => {
    const where = filterToPrismaWhere({
      attribute: "active",
      op: "ne",
      value: false,
    });
    expect(where).toEqual({ isActive: { not: false } });
  });

  it("op 'pr' (presence) génère 'not: null'", () => {
    const where = filterToPrismaWhere({
      attribute: "displayName",
      op: "pr",
      value: null,
    });
    expect(where).toEqual({ name: { not: null } });
  });

  it("retourne null pour attribut non mappé (refuse l'inconnu)", () => {
    expect(
      filterToPrismaWhere({
        attribute: "unknownField",
        op: "eq",
        value: "x",
      }),
    ).toBe(null);
  });

  it("retourne null pour op 'co' sans string (sécurité)", () => {
    expect(
      filterToPrismaWhere({
        attribute: "userName",
        op: "co",
        value: 42,
      }),
    ).toBe(null);
  });
});

describe("Integration parseScimFilter → filterToPrismaWhere", () => {
  it("flow complet : 'userName eq \"alice@humanix.example\"' → where Prisma", () => {
    const filter = parseScimFilter('userName eq "alice@humanix.example"');
    expect(filter).not.toBe(null);
    const where = filterToPrismaWhere(filter!);
    expect(where).toEqual({ email: "alice@humanix.example" });
  });

  it("flow complet : 'active eq true' → where Prisma", () => {
    const filter = parseScimFilter("active eq true");
    expect(filter).not.toBe(null);
    const where = filterToPrismaWhere(filter!);
    expect(where).toEqual({ isActive: true });
  });
});

// Les adresses sont enregistrees en minuscules : un annuaire qui cherche
// "Camille.Martin@Entreprise.example" doit trouver le compte.
describe("filterToPrismaWhere : une adresse se cherche sans casse", () => {
  it("userName eq et emails.value eq cherchent l'adresse en minuscules", () => {
    for (const attribut of ["userName", "emails.value"]) {
      const f = parseScimFilter(
        `${attribut} eq "Camille.Martin@Entreprise.Example"`,
      );
      expect(filterToPrismaWhere(f!)).toEqual({
        email: "camille.martin@entreprise.example",
      });
    }
  });

  it("userName ne aussi", () => {
    const f = parseScimFilter('userName ne "A@B.Example"');
    expect(filterToPrismaWhere(f!)).toEqual({ email: { not: "a@b.example" } });
  });

  it("un identifiant ou un nom gardent leur casse", () => {
    expect(filterToPrismaWhere(parseScimFilter('id eq "cmAbC123"')!)).toEqual({
      id: "cmAbC123",
    });
    expect(
      filterToPrismaWhere(parseScimFilter('displayName eq "Camille MARTIN"')!),
    ).toEqual({ name: "Camille MARTIN" });
  });
});

// Un filtre ne rend que ce que la base sait evaluer. Ce que la colonne ne sait
// pas comparer rend null, et la route repond 400 invalidFilter : une clause
// que la base refuse ferait lever la route au lieu de la faire repondre. La
// route elle-meme se joue dans app/scim/v2/Users/filtre.test.ts.
describe("filterToPrismaWhere : la table ne connaît que ses propres attributs", () => {
  // Les noms que tout objet et toute Map heritent : aucun n'est un attribut.
  const herites = [
    ...new Set(
      [Object.prototype, Map.prototype].flatMap((p) =>
        Object.getOwnPropertyNames(p),
      ),
    ),
  ];

  it("aucun nom hérité n'est un attribut, sous aucune casse ni aucun opérateur", () => {
    expect(herites).toContain("constructor");
    expect(herites).toContain("__proto__");
    for (const nom of herites) {
      for (const attribute of [nom, nom.toLowerCase(), nom.toUpperCase()]) {
        for (const op of ["eq", "ne", "co", "sw", "ew", "pr"] as const) {
          expect(
            filterToPrismaWhere({
              attribute,
              op,
              value: op === "pr" ? null : "x",
            }),
            `${attribute} ${op}`,
          ).toBeNull();
        }
      }
    }
  });

  it("l'analyse accepte « constructor », la traduction le refuse", () => {
    for (const texte of [
      'constructor eq "x"',
      'Constructor ne "x"',
      'CONSTRUCTOR co "x"',
      "constructor pr",
    ]) {
      const f = parseScimFilter(texte);
      expect(f, texte).not.toBeNull();
      expect(filterToPrismaWhere(f!), texte).toBeNull();
    }
  });
});

describe("filterToPrismaWhere : ce que la colonne ne sait pas comparer rend null", () => {
  const TEXTES = [
    "userName",
    "emails.value",
    "externalId",
    "id",
    "displayName",
  ];
  const TOUJOURS_RENSEIGNES = [
    "userName",
    "emails.value",
    "externalId",
    "id",
    "active",
  ];

  it("un nombre ou un booléen face à un texte", () => {
    for (const attribute of TEXTES) {
      for (const op of ["eq", "ne", "co", "sw", "ew"] as const) {
        for (const value of [5, 0, 1.5, Number.NaN, true, false]) {
          expect(
            filterToPrismaWhere({ attribute, op, value }),
            `${attribute} ${op} ${value}`,
          ).toBeNull();
        }
      }
    }
  });

  it("autre chose qu'un booléen face à « active »", () => {
    for (const op of ["eq", "ne"] as const) {
      for (const value of ["true", "x", "", 1, 0, Number.NaN]) {
        expect(
          filterToPrismaWhere({ attribute: "active", op, value }),
          `active ${op} ${JSON.stringify(value)}`,
        ).toBeNull();
      }
    }
  });

  it("une recherche de texte dans « active »", () => {
    for (const op of ["co", "sw", "ew"] as const) {
      for (const value of ["t", "true", true]) {
        expect(
          filterToPrismaWhere({ attribute: "active", op, value }),
          `active ${op} ${JSON.stringify(value)}`,
        ).toBeNull();
      }
    }
  });

  it("null face à un attribut toujours renseigné", () => {
    for (const attribute of TOUJOURS_RENSEIGNES) {
      for (const op of ["eq", "ne"] as const) {
        expect(
          filterToPrismaWhere({ attribute, op, value: null }),
          `${attribute} ${op} null`,
        ).toBeNull();
      }
    }
  });

  it("null face à displayName, qui peut rester vide : la comparaison se fait", () => {
    expect(
      filterToPrismaWhere({ attribute: "displayName", op: "eq", value: null }),
    ).toEqual({ name: null });
    expect(
      filterToPrismaWhere({ attribute: "displayName", op: "ne", value: null }),
    ).toEqual({ name: { not: null } });
  });

  it("un texte qui porte l'octet nul, que PostgreSQL ne range pas", () => {
    for (const attribute of TEXTES) {
      for (const op of ["eq", "ne", "co", "sw", "ew"] as const) {
        expect(
          filterToPrismaWhere({ attribute, op, value: "a\u0000b" }),
          `${attribute} ${op}`,
        ).toBeNull();
      }
    }
  });

  // true, false et null s'ecrivent en minuscules. En majuscules, l'analyse
  // n'y lit ni un booleen ni null : rien n'en est traduit.
  it("un littéral écrit en majuscules", () => {
    for (const texte of [
      "active eq TRUE",
      "active ne False",
      "displayName eq NULL",
      "displayName ne Null",
      "userName eq TRUE",
    ]) {
      const f = parseScimFilter(texte);
      expect(f === null ? null : filterToPrismaWhere(f), texte).toBeNull();
    }
  });
});

describe("filterToPrismaWhere : « pr » sur un attribut toujours renseigné", () => {
  it("ne restreint pas la liste : chaque compte porte cet attribut", () => {
    for (const attribute of [
      "userName",
      "emails.value",
      "externalId",
      "id",
      "active",
    ]) {
      expect(
        filterToPrismaWhere({ attribute, op: "pr", value: null }),
        attribute,
      ).toEqual({});
    }
  });
});

// Dans un motif de recherche, PostgreSQL lit "%" et "_" comme des jokers et
// "\" comme leur echappement. Un filtre SCIM cherche le texte tel quel.
describe("filterToPrismaWhere : une recherche de texte se fait à la lettre", () => {
  it("échappe %, _ et \\ dans co, sw et ew", () => {
    const value = "100%_a\\b";
    const motif = "100\\%\\_a\\\\b";
    expect(
      filterToPrismaWhere({ attribute: "userName", op: "co", value }),
    ).toEqual({ email: { contains: motif, mode: "insensitive" } });
    expect(filterToPrismaWhere({ attribute: "id", op: "sw", value })).toEqual({
      id: { startsWith: motif, mode: "insensitive" },
    });
    expect(
      filterToPrismaWhere({ attribute: "displayName", op: "ew", value }),
    ).toEqual({ name: { endsWith: motif, mode: "insensitive" } });
  });

  it("un texte qui finit par \\ ne finit pas le motif par un échappement", () => {
    expect(
      filterToPrismaWhere({ attribute: "displayName", op: "ew", value: "a\\" }),
    ).toEqual({ name: { endsWith: "a\\\\", mode: "insensitive" } });
  });

  it("eq et ne comparent, ils ne cherchent pas : rien n'y est échappé", () => {
    expect(
      filterToPrismaWhere({
        attribute: "displayName",
        op: "eq",
        value: "100%_a\\b",
      }),
    ).toEqual({ name: "100%_a\\b" });
    expect(
      filterToPrismaWhere({ attribute: "id", op: "ne", value: "a_b" }),
    ).toEqual({ id: { not: "a_b" } });
  });
});

describe("filterToPrismaWhere : ce que la table dit de chaque attribut", () => {
  it("une adresse se compare en minuscules, sans les espaces qui l'entourent", () => {
    const value = "  Camille.Martin@Entreprise.Example ";
    const attendue = "camille.martin@entreprise.example";
    for (const attribute of ["userName", "emails.value"]) {
      expect(filterToPrismaWhere({ attribute, op: "eq", value })).toEqual({
        email: attendue,
      });
      expect(filterToPrismaWhere({ attribute, op: "ne", value })).toEqual({
        email: { not: attendue },
      });
    }
  });

  it("un nom ou un identifiant se compare tel qu'il est écrit", () => {
    expect(
      filterToPrismaWhere({
        attribute: "displayName",
        op: "eq",
        value: " Camille MARTIN ",
      }),
    ).toEqual({ name: " Camille MARTIN " });
  });

  it("externalId se cherche dans l'identifiant du compte", () => {
    expect(
      filterToPrismaWhere({
        attribute: "externalId",
        op: "eq",
        value: "cmAbC123",
      }),
    ).toEqual({ id: "cmAbC123" });
  });

  it("une comparaison d'ordre (gt, ge, lt, le) n'est traduite pour aucun attribut", () => {
    for (const attribute of [
      "userName",
      "emails.value",
      "externalId",
      "id",
      "displayName",
      "active",
    ]) {
      for (const op of ["gt", "ge", "lt", "le"] as const) {
        for (const value of ["2026-01-01T00:00:00Z", 5, true]) {
          expect(
            filterToPrismaWhere({ attribute, op, value }),
            `${attribute} ${op} ${value}`,
          ).toBeNull();
        }
      }
    }
  });
});
