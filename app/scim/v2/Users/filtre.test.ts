// SPDX-License-Identifier: AGPL-3.0-or-later
//
// GET /scim/v2/Users : aucun filtre ne fait lever la route.
//
// Un filtre que le serveur ne sait pas évaluer répond 400 invalidFilter
// (RFC 7644, section 3.4.2.2). La règle tient dans lib/scim/filter.ts, qui ne
// rend que des clauses que la base sait évaluer : une clause qu'elle refuse
// fait lever la route, donc répondre 500.
//
// 1. La VRAIE route. Seules la vérification de la clé d'API et la limite de
//    débit sont remplacées. La base simulée est STRICTE : elle lit dans le
//    schéma Prisma le type de chaque colonne de User et refuse, comme la
//    vraie base, un argument inconnu, une valeur d'un autre type, null pour
//    une colonne toujours renseignée, l'octet nul et un motif de recherche
//    qui finit par un échappement. Elle évalue les motifs comme PostgreSQL :
//    « % » et « _ » y sont des jokers.
// 2. Tout filtre fait d'un attribut, d'un opérateur et d'une valeur : la
//    route répond 200 ou 400, et un refus ne lit aucun compte.
// 3. Ce que la liste rend pour les filtres dont la réponse a changé.

import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
// On remplace la vérification de la clé, pas la lecture de ses portées.
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
// La limite est de 200 demandes par minute et par espace : le balayage en
// fait davantage.
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: () => undefined,
}));
vi.mock("@/lib/audit", () => {
  const noms = () => new Proxy({}, { get: (_cible, nom) => nom });
  return {
    auditLog: () => Promise.resolve(true),
    AuditActions: noms(),
    AuditOutcomes: noms(),
    AuditSeverities: noms(),
  };
});

// ---------------------------------------------------------------------------
// La base simulée stricte.
// ---------------------------------------------------------------------------

/** Ce que lèverait le client Prisma, ou PostgreSQL derrière lui. */
class RefusDeLaBase extends Error {}
function refuser(raison: string): never {
  throw new RefusDeLaBase(raison);
}

type Compte = {
  id: string;
  tenantId: string;
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};
type Filtre = Record<string, unknown>;
type Colonne = { type: string; requise: boolean };

// Le type de chaque colonne de User et son caractère obligatoire, lus dans le
// schéma : si la table de lib/scim/filter.ts s'en écarte, la base refuse.
const COLONNES = new Map(
  Prisma.dmmf.datamodel.models
    .find((m) => m.name === "User")!
    .fields.filter((f) => f.kind === "scalar")
    .map((f): [string, Colonne] => [
      f.name,
      { type: f.type, requise: f.isRequired },
    ]),
);

const comptes: Compte[] = [];
const lectures = vi.fn();

// Plus stricte que la vraie base sur un point : un nombre invalide (NaN) face
// à une colonne qui peut rester vide. Le client l'envoie comme null et la
// base l'accepte ; ici c'est un refus, le filtre n'ayant aucun nombre à
// envoyer.
function texte(v: unknown, ou: string): string {
  if (typeof v !== "string") return refuser(`${ou} : un texte est attendu`);
  if (v.includes("\u0000")) return refuser(`${ou} : octet nul`);
  return v;
}

function booleen(v: unknown, ou: string): boolean {
  return typeof v === "boolean" ? v : refuser(`${ou} : un booléen est attendu`);
}

/**
 * Un motif LIKE comme PostgreSQL le lit : « % » vaut toute suite de
 * caractères, « _ » un caractère, « \ » rend à la lettre celui qui le suit.
 */
function motif(modele: string, sansCasse: boolean): RegExp {
  const lettres = Array.from(modele);
  const aLaLettre = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let source = "";
  for (let i = 0; i < lettres.length; i += 1) {
    if (lettres[i] === "\\") {
      i += 1;
      if (i === lettres.length) {
        refuser("LIKE pattern must not end with escape character");
      }
      source += aLaLettre(lettres[i]);
    } else if (lettres[i] === "%") source += ".*";
    else if (lettres[i] === "_") source += ".";
    else source += aLaLettre(lettres[i]);
  }
  return new RegExp(`^${source}$`, sansCasse ? "isu" : "su");
}

/**
 * Une valeur satisfait-elle la condition posée sur sa colonne ? Chaque
 * opérateur est examiné, même quand un autre a déjà tranché : la base refuse
 * une clause entière, elle ne la juge pas ligne à ligne.
 */
function vaut(valeur: unknown, condition: unknown, nom: string): boolean {
  const colonne = COLONNES.get(nom) ?? refuser(`argument inconnu : ${nom}`);
  if (colonne.type !== "String" && colonne.type !== "Boolean") {
    refuser(`${nom} : type ${colonne.type} non simulé`);
  }
  const operateurs: Filtre =
    condition !== null && typeof condition === "object"
      ? (condition as Filtre)
      : { equals: condition };
  const { mode, ...comparaisons } = operateurs;
  const sansCasse = mode === "insensitive";
  if (mode !== undefined && (colonne.type !== "String" || !sansCasse)) {
    refuser(`${nom}.mode : non simulé`);
  }
  return Object.entries(comparaisons)
    .map(([operateur, attendu]) => {
      const ou = `${nom}.${operateur}`;
      if (operateur === "equals" || operateur === "not") {
        if (sansCasse) refuser(`${ou} sans casse : non simulé`);
        if (attendu === null) {
          if (colonne.requise) {
            refuser(`${ou} : null, pour une colonne toujours renseignée`);
          }
          return (valeur === null) === (operateur === "equals");
        }
        const compare =
          colonne.type === "Boolean"
            ? booleen(attendu, ou)
            : texte(attendu, ou);
        // En SQL, « <> » écarte aussi les valeurs nulles.
        return operateur === "equals"
          ? valeur === compare
          : valeur !== null && valeur !== compare;
      }
      if (colonne.type !== "String") return refuser(`argument inconnu : ${ou}`);
      const cherche = (modele: string) => {
        const m = motif(modele, sansCasse);
        return typeof valeur === "string" && m.test(valeur);
      };
      switch (operateur) {
        case "contains":
          return cherche(`%${texte(attendu, ou)}%`);
        case "startsWith":
          return cherche(`${texte(attendu, ou)}%`);
        case "endsWith":
          return cherche(`%${texte(attendu, ou)}`);
        default:
          return refuser(`argument inconnu : ${ou}`);
      }
    })
    .every(Boolean);
}

/** Un compte satisfait-il le filtre d'une lecture ? Sans court-circuit, lui non plus. */
function satisfait(compte: Compte, filtre: Filtre): boolean {
  return Object.entries(filtre)
    .map(([cle, condition]) => {
      if (cle === "AND" || cle === "OR" || cle === "NOT") {
        const sous = (Array.isArray(condition) ? condition : [condition]).map(
          (f) => satisfait(compte, f as Filtre),
        );
        if (cle === "AND") return sous.every(Boolean);
        return cle === "OR" ? sous.some(Boolean) : !sous.some(Boolean);
      }
      return vaut(compte[cle as keyof Compte], condition, cle);
    })
    .every(Boolean);
}

const TEMOIN: Compte = {
  id: "temoin",
  tenantId: "aucun",
  email: "temoin@entreprise.example",
  name: null,
  role: "LEARNER",
  service: null,
  isActive: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

/**
 * Les comptes qu'une lecture rend. Le filtre est d'abord examiné sur un compte
 * témoin : une table vide ne le dispense pas d'être valide.
 */
function lus(where: Filtre): Compte[] {
  satisfait(TEMOIN, where);
  return comptes
    .filter((c) => satisfait(c, where))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      count: async (a: { where: Filtre }) => {
        lectures("user.count", a);
        return lus(a.where).length;
      },
      findMany: async (a: { where: Filtre; skip?: number; take?: number }) => {
        lectures("user.findMany", a);
        const debut = a.skip ?? 0;
        return lus(a.where).slice(
          debut,
          a.take === undefined ? undefined : debut + a.take,
        );
      },
    },
  },
}));

import { GET } from "./route";

const ERREUR = "urn:ietf:params:scim:api:messages:2.0:Error";
const CLE_DE_LECTURE = {
  ok: true,
  tenantId: "t1",
  apiKeyId: "k1",
  scopes: ["read"],
};

function demander(filtre: string) {
  return GET(
    new Request(
      `http://test/scim/v2/Users?filter=${encodeURIComponent(filtre)}`,
      { headers: { authorization: "Bearer hxa_x" } },
    ),
  );
}

/** Les identifiants que la liste rend pour ce filtre, qui doit être accepté. */
async function ids(filtre: string): Promise<string[]> {
  const res = await demander(filtre);
  expect(res.status, filtre).toBe(200);
  const c = (await res.json()) as {
    totalResults: number;
    Resources: { id: string }[];
  };
  expect(c.totalResults, filtre).toBe(c.Resources.length);
  return c.Resources.map((r) => r.id);
}

function semer(id: string, compte: Partial<Compte>) {
  const rang = comptes.length;
  comptes.push({
    id,
    tenantId: "t1",
    email: `${id}@entreprise.example`,
    name: null,
    role: "LEARNER",
    service: null,
    isActive: true,
    createdAt: new Date(Date.UTC(2026, 0, 5 + rang)),
    updatedAt: new Date(Date.UTC(2026, 5, 1 + rang)),
    ...compte,
  });
}

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue(CLE_DE_LECTURE);
  lectures.mockReset();
  comptes.length = 0;
  semer("camille", {
    email: "camille.martin@entreprise.example",
    name: "Camille Martin",
  });
  semer("sam", { email: "sam.petit@entreprise.example", isActive: false });
  // Le seul compte qui porte « _ », « % » et « \ ».
  semer("john", { email: "jo_hn@entreprise.example", name: "Jo_hn 100% a\\" });
  semer("ailleurs", {
    tenantId: "t2",
    email: "alex.durand@autre.example",
    name: "Alex Durand",
  });
});

// ---------------------------------------------------------------------------
// 2. Le balayage.
// ---------------------------------------------------------------------------

const CONNUS = [
  "userName",
  "emails.value",
  "externalId",
  "id",
  "displayName",
  "active",
];
// Les noms que tout objet et toute Map héritent. L'analyse du filtre ne
// laisse passer que ceux qui commencent par une lettre.
const HERITES = [
  ...new Set(
    [Object.prototype, Map.prototype].flatMap((p) =>
      Object.getOwnPropertyNames(p),
    ),
  ),
];
const OPERATEURS = ["eq", "ne", "co", "sw", "ew", "gt", "ge", "lt", "le"];
// Telles qu'un annuaire les écrit dans le filtre : « \\ » y vaut « \ ».
const VALEURS = [
  '"x"',
  '""',
  '"Camille"',
  '"a\u0000b"',
  '"%"',
  '"_"',
  '"\\\\"',
  '"a\\\\"',
  '"\\\\%"',
  '"100%_a\\\\b"',
  "5",
  "1.5",
  "0",
  "true",
  "false",
  "null",
  // En majuscules, l'analyse du filtre n'y lit ni un booléen ni null.
  "TRUE",
  "Null",
];

// Un attribut connu se croise avec tout opérateur et toute valeur. Un nom
// hérité n'a pas de colonne : deux valeurs suffisent à le dire.
function balayage(): string[] {
  const filtres: string[] = [];
  const croiser = (attribut: string, valeurs: string[]) => {
    for (const operateur of OPERATEURS) {
      for (const valeur of valeurs) {
        filtres.push(`${attribut} ${operateur} ${valeur}`);
      }
    }
    filtres.push(`${attribut} pr`);
  };
  for (const attribut of [...CONNUS, "attributInconnu"]) {
    croiser(attribut, VALEURS);
  }
  for (const attribut of [...HERITES, "Constructor", "CONSTRUCTOR"]) {
    croiser(attribut, ['"x"', "5"]);
  }
  return filtres;
}

const lisible = (filtre: string) => filtre.replaceAll("\u0000", "\\0");

describe("GET /scim/v2/Users : aucun filtre ne fait lever la route", () => {
  it("tout filtre répond 200 ou 400, et un refus ne lit aucun compte", async () => {
    const ecarts: string[] = [];
    let acceptes = 0;
    let refuses = 0;
    for (const filtre of balayage()) {
      lectures.mockClear();
      let res: Response;
      try {
        res = await demander(filtre);
      } catch (e) {
        ecarts.push(`${lisible(filtre)} : la route lève (${String(e)})`);
        continue;
      }
      if (res.status === 200) {
        acceptes += 1;
        continue;
      }
      const c = (await res.json()) as { scimType?: string };
      if (res.status !== 400 || c.scimType !== "invalidFilter") {
        ecarts.push(`${lisible(filtre)} : ${res.status} ${c.scimType}`);
      } else if (lectures.mock.calls.length > 0) {
        ecarts.push(`${lisible(filtre)} : refusé après une lecture`);
      } else {
        refuses += 1;
      }
    }
    expect(ecarts).toEqual([]);
    // Le balayage a vu les deux issues, et en nombre.
    expect(acceptes).toBeGreaterThan(200);
    expect(refuses).toBeGreaterThan(1000);
    // Plus d'un millier de demandes : le délai ordinaire serait court sur
    // une machine chargée.
  }, 30_000);
});

describe("GET /scim/v2/Users : un filtre que le serveur ne sait pas évaluer", () => {
  it.each([
    ["un nom que tout objet hérite", 'constructor eq "x"'],
    ["le même, en test de présence", "constructor pr"],
    ["le même, sous une autre casse", 'Constructor ne "x"'],
    ["un attribut inconnu", 'attributInconnu eq "x"'],
    ["un nombre face à une adresse", "userName eq 5"],
    ["un booléen face à un identifiant", "id ne true"],
    ["un texte face à « active »", 'active eq "true"'],
    ["une recherche de texte dans « active »", 'active co "t"'],
    ["null face à une adresse", "userName eq null"],
    ["null face à « active »", "active ne null"],
    ["un booléen écrit en majuscules", "active eq TRUE"],
    ["null écrit en majuscules", "displayName eq NULL"],
    ["l'octet nul dans une égalité", 'userName eq "a\u0000b"'],
    ["l'octet nul dans une recherche", 'displayName co "a\u0000b"'],
  ])("%s : 400 invalidFilter, sans lire un compte", async (_nom, filtre) => {
    const res = await demander(filtre);
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe("application/scim+json");
    expect(await res.json()).toMatchObject({
      schemas: [ERREUR],
      status: "400",
      scimType: "invalidFilter",
    });
    expect(lectures).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 3. Ce que la liste rend.
// ---------------------------------------------------------------------------

describe("GET /scim/v2/Users : ce que la liste rend", () => {
  it("« pr » sur un attribut toujours renseigné rend tous les comptes de l'espace, et eux seuls", async () => {
    for (const attribut of [
      "userName",
      "emails.value",
      "externalId",
      "id",
      "active",
    ]) {
      expect(await ids(`${attribut} pr`), attribut).toEqual([
        "camille",
        "sam",
        "john",
      ]);
    }
  });

  it("« displayName pr » ne rend que les comptes nommés", async () => {
    expect(await ids("displayName pr")).toEqual(["camille", "john"]);
  });

  it("« displayName eq null » rend les comptes sans nom, « ne null » les autres", async () => {
    expect(await ids("displayName eq null")).toEqual(["sam"]);
    expect(await ids("displayName ne null")).toEqual(["camille", "john"]);
  });

  it("une recherche se fait à la lettre : « _ » et « % » ne sont pas des jokers", async () => {
    expect(await ids('userName co "_"')).toEqual(["john"]);
    // En joker, « a_i » trouverait « ami » dans l'adresse de Camille.
    expect(await ids('userName co "a_i"')).toEqual([]);
    expect(await ids('userName co "%"')).toEqual([]);
    expect(await ids('displayName co "%"')).toEqual(["john"]);
    expect(await ids('displayName sw "Jo_"')).toEqual(["john"]);
    expect(await ids('displayName sw "%"')).toEqual([]);
    expect(await ids('displayName ew "_"')).toEqual([]);
  });

  it("un texte qui finit par « \\ » se cherche comme un autre", async () => {
    expect(await ids('displayName ew "\\\\"')).toEqual(["john"]);
    expect(await ids('displayName ew "a\\\\"')).toEqual(["john"]);
    expect(await ids('displayName co "\\\\"')).toEqual(["john"]);
    expect(await ids('userName ew "\\\\"')).toEqual([]);
  });

  it("la recherche reste sans casse, et l'égalité d'adresse aussi", async () => {
    expect(await ids('displayName co "CAMILLE"')).toEqual(["camille"]);
    expect(
      await ids('userName eq "Camille.Martin@Entreprise.Example"'),
    ).toEqual(["camille"]);
    expect(
      await ids('emails.value eq " camille.martin@entreprise.example "'),
    ).toEqual(["camille"]);
    expect(await ids("active eq false")).toEqual(["sam"]);
  });

  it("externalId retrouve le compte par son identifiant", async () => {
    expect(await ids('externalId eq "sam"')).toEqual(["sam"]);
    expect(await ids('externalId eq "ailleurs"')).toEqual([]);
  });

  it("une comparaison d'ordre reste refusée : 400", async () => {
    for (const filtre of [
      'userName gt "a"',
      "active ge true",
      'displayName lt "z"',
      "id le 5",
    ]) {
      const res = await demander(filtre);
      expect(res.status, filtre).toBe(400);
    }
    expect(lectures).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// La base simulée, jugée à son tour.
// ---------------------------------------------------------------------------

describe("la base simulée refuse ce que la vraie base refuse", () => {
  // Relevé le 2027-01-01 sur PostgreSQL 17 avec Prisma 6.19 : chacune de ces
  // clauses fait lever le client ou la base. Si la base simulée les
  // acceptait, le balayage ne prouverait rien. Le balayage entier a été
  // rejoué ce jour-là sur la vraie base : mêmes réponses et mêmes totaux.
  it.each<[string, Filtre]>([
    ["un argument qui n'est pas une colonne", { [String(Object)]: "x" }],
    ["un nombre pour un texte", { email: 5 }],
    ["un booléen pour un texte", { name: { not: true } }],
    ["un texte pour un booléen", { isActive: "true" }],
    [
      "une recherche de texte dans un booléen",
      { isActive: { contains: "t", mode: "insensitive" } },
    ],
    ["null pour une colonne toujours renseignée", { email: null }],
    [
      "« not: null » pour une colonne toujours renseignée",
      { id: { not: null } },
    ],
    ["l'octet nul", { email: "a\u0000b" }],
    [
      "l'octet nul dans un motif",
      { name: { contains: "a\u0000b", mode: "insensitive" } },
    ],
    [
      "un motif qui finit par un échappement",
      { name: { endsWith: "a\\", mode: "insensitive" } },
    ],
  ])("%s", (_nom, clause) => {
    expect(() => lus({ tenantId: "t1", ...clause })).toThrow(RefusDeLaBase);
  });

  it("accepte ce que la vraie base accepte", () => {
    for (const clause of [
      {},
      { name: null },
      { name: { not: null } },
      { isActive: { not: false } },
      { name: { endsWith: "a\\\\", mode: "insensitive" } },
      { NOT: { email: { endsWith: "@ailleurs.example" } } },
    ]) {
      expect(() => lus({ tenantId: "t1", ...clause })).not.toThrow();
    }
  });

  it("lit « _ » comme un joker dans un motif, et à la lettre une fois échappé", () => {
    const trouves = (contains: string) =>
      lus({ tenantId: "t1", email: { contains, mode: "insensitive" } }).map(
        (c) => c.id,
      );
    expect(trouves("_")).toEqual(["camille", "sam", "john"]);
    expect(trouves("\\_")).toEqual(["john"]);
  });
});
