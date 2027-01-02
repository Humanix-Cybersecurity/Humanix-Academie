// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un compte anonymisé n'existe plus pour l'annuaire.
//
// La purge de rétention anonymise un compte inactif : sa ligne reste, sans le
// nom ni l'adresse de la personne (lib/data-retention.ts). Pour SCIM, ce
// compte est introuvable : 404 sur toute opération par identifiant, absent
// des listes et des membres des groupes (lib/scim/visibility.ts, RFC 7644,
// section 3.6).
//
// 1. Les VRAIES routes, par leur vraie garde. Seule la vérification de la clé
//    d'API est remplacée ; la portée de la clé, la limite de débit, la
//    lecture du compte et les refus sont ceux des routes. La base simulée
//    ÉVALUE le filtre de chaque lecture : une règle retirée d'une route, ou
//    affaiblie, rend le compte anonymisé à l'annuaire et fait échouer l'essai.
// 2. Le filtre, tenu d'accord avec `isAnonymizedEmail`.
// 3. La règle, lue dans les sources : aucune lecture de comptes ne l'évite.
// 4. La page publique /integrations/scim ne dit que ce que font les routes.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
// On remplace la vérification de la clé, pas la lecture de ses portées.
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: () => undefined,
}));

// Le journal d'audit de la console : on garde le nom des actions, on n'écrit
// pas en base.
const audit = vi.fn();
vi.mock("@/lib/audit", () => {
  const noms = () => new Proxy({}, { get: (_cible, nom) => nom });
  return {
    auditLog: (a: unknown) => {
      audit(a);
      return Promise.resolve(true);
    },
    AuditActions: noms(),
    AuditOutcomes: noms(),
    AuditSeverities: noms(),
  };
});

// ---------------------------------------------------------------------------
// La base simulée. Elle évalue les filtres comme PostgreSQL les évalue sous
// Prisma, et refuse ce qu'elle ne sait pas évaluer plutôt que de l'ignorer.
// ---------------------------------------------------------------------------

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

const comptes = new Map<string, Compte>();
const lectures = vi.fn();
const ecritures = vi.fn();
const evenements = vi.fn();

/** Une valeur satisfait-elle la condition posée sur sa colonne ? */
function vaut(valeur: unknown, condition: unknown): boolean {
  if (
    condition === null ||
    typeof condition !== "object" ||
    condition instanceof Date
  ) {
    return valeur === condition;
  }
  const { mode, ...operateurs } = condition as Filtre;
  const plier = (v: unknown) =>
    mode === "insensitive" && typeof v === "string" ? v.toLowerCase() : v;
  const texte = plier(valeur);
  return Object.entries(operateurs).every(([operateur, brut]) => {
    const attendu = plier(brut);
    switch (operateur) {
      case "equals":
        return texte === attendu;
      case "not":
        // `not: null` garde les valeurs renseignées ; toute autre négation
        // écarte aussi les valeurs nulles, comme en SQL.
        return attendu === null
          ? valeur !== null
          : valeur !== null && texte !== attendu;
      case "contains":
        return typeof texte === "string" && texte.includes(String(attendu));
      case "startsWith":
        return typeof texte === "string" && texte.startsWith(String(attendu));
      case "endsWith":
        return typeof texte === "string" && texte.endsWith(String(attendu));
      default:
        throw new Error(`opérateur non simulé : ${operateur}`);
    }
  });
}

/** Un compte satisfait-il le filtre d'une lecture ? */
function satisfait(compte: Compte, filtre: Filtre): boolean {
  return Object.entries(filtre).every(([cle, condition]) => {
    if (cle === "NOT") return !satisfait(compte, condition as Filtre);
    if (!(cle in compte)) throw new Error(`colonne non simulée : ${cle}`);
    return vaut(compte[cle as keyof Compte], condition);
  });
}

function trouves(filtre: Filtre): Compte[] {
  return [...comptes.values()]
    .filter((c) => satisfait(c, filtre))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** Les tables que les routes lisent et écrivent dans ces essais. */
function tables() {
  return {
    user: {
      findFirst: async (a: { where: Filtre }) => {
        lectures("user.findFirst", a);
        const c = trouves(a.where)[0];
        return c ? { ...c } : null;
      },
      findMany: async (a: { where: Filtre; skip?: number; take?: number }) => {
        lectures("user.findMany", a);
        const debut = a.skip ?? 0;
        return trouves(a.where)
          .slice(debut, a.take === undefined ? undefined : debut + a.take)
          .map((c) => ({ ...c }));
      },
      count: async (a: { where: Filtre }) => {
        lectures("user.count", a);
        return trouves(a.where).length;
      },
      // Le contrôle d'unicité de la création : toute la plateforme.
      findUnique: async (a: { where: { email: string } }) => {
        lectures("user.findUnique", a);
        const c = [...comptes.values()].find((x) => x.email === a.where.email);
        return c ? { ...c } : null;
      },
      create: async (a: { data: Partial<Compte> & { email: string } }) => {
        ecritures("user.create", a);
        const c: Compte = {
          name: null,
          role: "LEARNER",
          service: null,
          isActive: true,
          tenantId: "t1",
          ...a.data,
          id: `u-neuf-${comptes.size + 1}`,
          createdAt: new Date("2027-01-01T09:00:00Z"),
          updatedAt: new Date("2027-01-01T09:00:00Z"),
        };
        comptes.set(c.id, c);
        return { ...c };
      },
      update: async (a: { where: { id: string }; data: Partial<Compte> }) => {
        ecritures("user.update", a);
        const c = comptes.get(a.where.id);
        if (!c) throw new Error("compte introuvable");
        Object.assign(c, a.data);
        return { ...c };
      },
    },
    event: {
      create: (a: unknown) => {
        evenements(a);
        return Promise.resolve({});
      },
    },
  };
}

vi.mock("@/lib/db", () => ({
  db: {
    get user() {
      return tables().user;
    },
    get event() {
      return tables().event;
    },
  },
}));

import { isAnonymizedEmail } from "@/lib/data-retention";
import { filterToPrismaWhere, type SimpleFilter } from "@/lib/scim/filter";
import { scimVisibleUsers } from "@/lib/scim/visibility";
import { GET as LISTE, POST as CREER } from "./Users/route";
import * as parIdentifiant from "./Users/[id]/route";
import { GET as GROUPES } from "./Groups/route";

const { DELETE, GET, PATCH, PUT } = parIdentifiant;

// Une clé qui écrit par SCIM (créée par un compte ADMIN) et une clé de lecture.
const CLE_SCIM = {
  ok: true,
  tenantId: "t1",
  apiKeyId: "k1",
  scopes: ["read", "scim"],
};
const CLE_DE_LECTURE = { ...CLE_SCIM, apiKeyId: "k2", scopes: ["read"] };

const PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
const USER = "urn:ietf:params:scim:schemas:core:2.0:User";

// L'adresse qu'avait la personne, et celle que la purge a écrite à la place.
const ADRESSE = "camille.martin@entreprise.example";
const ANONYMISEE = "purged-u-ancien@anonymized.local";

function requete(methode: string, chemin: string, corps?: unknown) {
  return new Request(`http://test/scim/v2/${chemin}`, {
    method: methode,
    headers: {
      authorization: "Bearer hxa_x",
      "content-type": "application/scim+json",
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
}
const contexte = (id: string) => ({ params: Promise.resolve({ id }) });

async function corps(res: Response): Promise<Record<string, unknown>> {
  const texte = await res.text();
  return texte ? (JSON.parse(texte) as Record<string, unknown>) : {};
}

// Les corps sont ceux que les annuaires envoient, d'après leur documentation
// (cf. app/scim/v2/Users/[id]/route.test.ts) : ils rendraient au compte
// l'adresse et le nom de la personne, et le réactiveraient.
const PAR_IDENTIFIANT: [string, (id: string) => Promise<Response>][] = [
  ["GET", (id) => GET(requete("GET", `Users/${id}`), contexte(id))],
  [
    "PUT (profil entier, forme d'Okta)",
    (id) =>
      PUT(
        requete("PUT", `Users/${id}`, {
          schemas: [USER],
          id,
          userName: ADRESSE,
          name: { givenName: "Camille", familyName: "Martin" },
          displayName: "Camille Martin",
          emails: [{ primary: true, value: ADRESSE, type: "work" }],
          active: true,
        }),
        contexte(id),
      ),
  ],
  [
    "PATCH (forme de Microsoft Entra ID)",
    (id) =>
      PATCH(
        requete("PATCH", `Users/${id}`, {
          schemas: [PATCH_OP],
          Operations: [
            { op: "Replace", path: "userName", value: ADRESSE },
            { op: "Replace", path: "displayName", value: "Camille Martin" },
            { op: "Replace", path: "active", value: "True" },
          ],
        }),
        contexte(id),
      ),
  ],
  [
    "PATCH (forme d'Okta, réactivation seule)",
    (id) =>
      PATCH(
        requete("PATCH", `Users/${id}`, {
          schemas: [PATCH_OP],
          Operations: [{ op: "replace", value: { active: true } }],
        }),
        contexte(id),
      ),
  ],
  ["DELETE", (id) => DELETE(requete("DELETE", `Users/${id}`), contexte(id))],
  [
    "DELETE ?hard=true",
    (id) => DELETE(requete("DELETE", `Users/${id}?hard=true`), contexte(id)),
  ],
];
const ECRITURES = PAR_IDENTIFIANT.filter(([nom]) => nom !== "GET");

async function liste(suite = "") {
  const res = await LISTE(requete("GET", `Users${suite}`));
  const c = await corps(res);
  const ressources = (c.Resources ?? []) as { id: string }[];
  return {
    statut: res.status,
    total: c.totalResults,
    parPage: c.itemsPerPage,
    ids: ressources.map((r) => r.id),
  };
}
const filtre = (expression: string) =>
  liste(`?filter=${encodeURIComponent(expression)}`);

function semer(id: string, compte: Partial<Compte>) {
  const rang = comptes.size;
  comptes.set(id, {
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

/** Un compte tel que la purge le laisse : ni nom, ni adresse, suspendu. */
function anonymise(id: string, compte: Partial<Compte> = {}) {
  semer(id, {
    email: `purged-${id}@anonymized.local`,
    name: null,
    isActive: false,
    ...compte,
  });
}

const ANONYMISES = ["u-ancien", "u-ancien-seul", "u-ancien-plateforme"];

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue(CLE_SCIM);
  audit.mockReset();
  lectures.mockReset();
  ecritures.mockReset();
  evenements.mockReset();
  comptes.clear();
  semer("u-vivant", {
    email: "alex.durand@entreprise.example",
    name: "Alex Durand",
    service: "Comptabilité",
  });
  // Suspendu par l'annuaire, pas anonymisé : il reste géré par SCIM.
  semer("u-suspendu", {
    email: "dominique.leroy@entreprise.example",
    name: "Dominique Leroy",
    service: "Comptabilité",
    isActive: false,
  });
  // Un compte anonymisé peut avoir gardé son service : sans la règle, il
  // resterait membre de son groupe.
  anonymise("u-ancien", { service: "Comptabilité" });
  anonymise("u-ancien-seul", { service: "Archives" });
  anonymise("u-ancien-plateforme", { role: "SUPERADMIN" });
  semer("u-ailleurs", { tenantId: "t2", email: "sacha@autre.example" });
  anonymise("u-ancien-ailleurs", { tenantId: "t2" });
});

it("le compte anonymisé des essais est celui que reconnaît la purge", () => {
  expect(comptes.get("u-ancien")?.email).toBe(ANONYMISEE);
  for (const id of [...ANONYMISES, "u-ancien-ailleurs"]) {
    expect(isAnonymizedEmail(comptes.get(id)!.email), id).toBe(true);
  }
  for (const id of ["u-vivant", "u-suspendu", "u-ailleurs"]) {
    expect(isAnonymizedEmail(comptes.get(id)!.email), id).toBe(false);
  }
});

// ---------------------------------------------------------------------------
// 1. Les routes.
// ---------------------------------------------------------------------------

describe("un compte anonymisé, visé par son identifiant", () => {
  it.each(PAR_IDENTIFIANT)(
    "%s : 404, la même réponse que pour un identifiant inconnu",
    async (_nom, appeler) => {
      const avant = { ...comptes.get("u-ancien")! };

      const ancien = await appeler("u-ancien");
      const inconnu = await appeler("u-inconnu");

      expect(ancien.status).toBe(404);
      expect(inconnu.status).toBe(404);
      expect(ancien.headers.get("content-type")).toBe(
        inconnu.headers.get("content-type"),
      );
      const dit = JSON.stringify(await corps(ancien));
      expect(dit).toContain("User u-ancien not found");
      expect(dit.replaceAll("u-ancien", "ID")).toBe(
        JSON.stringify(await corps(inconnu)).replaceAll("u-inconnu", "ID"),
      );
      // Rien de la ligne ne sort, rien n'y est écrit, rien au journal.
      expect(dit).not.toContain("anonymized.local");
      expect(comptes.get("u-ancien")).toEqual(avant);
      expect(ecritures).not.toHaveBeenCalled();
      expect(evenements).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    },
  );

  it("la route le cherche par la règle, et par elle seule", async () => {
    await GET(requete("GET", "Users/u-ancien"), contexte("u-ancien"));
    expect(lectures.mock.calls).toEqual([
      ["user.findFirst", { where: scimVisibleUsers("t1", { id: "u-ancien" }) }],
    ]);
  });

  it.each(ECRITURES)(
    "%s par une clé de lecture : 403 avant toute lecture, qui ne dit rien du compte",
    async (_nom, appeler) => {
      auth.mockResolvedValue(CLE_DE_LECTURE);
      const reponses = [
        await appeler("u-ancien"),
        await appeler("u-inconnu"),
        await appeler("u-vivant"),
      ];
      expect(reponses.map((r) => r.status)).toEqual([403, 403, 403]);
      const dits = await Promise.all(reponses.map(corps));
      expect(dits[0]).toEqual(dits[1]);
      expect(dits[0]).toEqual(dits[2]);
      expect(lectures).not.toHaveBeenCalled();
      expect(ecritures).not.toHaveBeenCalled();
    },
  );

  it("une clé de lecture ne le lit pas davantage", async () => {
    auth.mockResolvedValue(CLE_DE_LECTURE);
    const res = await GET(
      requete("GET", "Users/u-ancien"),
      contexte("u-ancien"),
    );
    expect(res.status).toBe(404);
  });

  it.each(PAR_IDENTIFIANT)(
    "%s : un compte anonymisé de la plateforme est introuvable lui aussi, pas refusé",
    async (_nom, appeler) => {
      expect(comptes.get("u-ancien-plateforme")?.role).toBe("SUPERADMIN");
      expect((await appeler("u-ancien-plateforme")).status).toBe(404);
      expect(ecritures).not.toHaveBeenCalled();
    },
  );

  it.each(PAR_IDENTIFIANT)(
    "%s : le compte anonymisé d'un autre espace reste introuvable",
    async (_nom, appeler) => {
      expect((await appeler("u-ancien-ailleurs")).status).toBe(404);
      expect((await appeler("u-ailleurs")).status).toBe(404);
      expect(ecritures).not.toHaveBeenCalled();
    },
  );
});

describe("témoins : la règle n'écarte que les comptes anonymisés", () => {
  it("un compte suspendu se lit, inactif, et l'annuaire le réactive", async () => {
    const lu = await GET(
      requete("GET", "Users/u-suspendu"),
      contexte("u-suspendu"),
    );
    expect(lu.status).toBe(200);
    expect(await corps(lu)).toMatchObject({
      id: "u-suspendu",
      userName: "dominique.leroy@entreprise.example",
      active: false,
    });

    const reactive = await PATCH(
      requete("PATCH", "Users/u-suspendu", {
        schemas: [PATCH_OP],
        Operations: [{ op: "replace", value: { active: true } }],
      }),
      contexte("u-suspendu"),
    );
    expect(reactive.status).toBe(200);
    expect(comptes.get("u-suspendu")?.isActive).toBe(true);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "USER_ACTIVATED",
    });
  });

  it("un compte actif se lit, s'écrit et se suspend comme avant", async () => {
    const lu = await GET(
      requete("GET", "Users/u-vivant"),
      contexte("u-vivant"),
    );
    expect(lu.status).toBe(200);
    expect(await corps(lu)).toMatchObject({ id: "u-vivant", active: true });

    // La même adresse : seul le nom change.
    const remplace = await PUT(
      requete("PUT", "Users/u-vivant", {
        schemas: [USER],
        userName: "alex.durand@entreprise.example",
        displayName: "Alex Durand-Petit",
      }),
      contexte("u-vivant"),
    );
    expect(remplace.status).toBe(200);
    expect(comptes.get("u-vivant")).toMatchObject({
      name: "Alex Durand-Petit",
      email: "alex.durand@entreprise.example",
      isActive: true,
    });

    const suspendu = await DELETE(
      requete("DELETE", "Users/u-vivant"),
      contexte("u-vivant"),
    );
    expect(suspendu.status).toBe(204);
    expect(comptes.get("u-vivant")?.isActive).toBe(false);
  });
});

describe("un compte anonymisé dans GET /scim/v2/Users", () => {
  it("n'est ni compté ni listé", async () => {
    expect(await liste()).toEqual({
      statut: 200,
      total: 2,
      parPage: 2,
      ids: ["u-vivant", "u-suspendu"],
    });
  });

  // Une recherche sans résultat répond 200 et une liste vide, jamais 404.
  it.each<[string, string[]]>([
    [`userName eq "${ANONYMISEE}"`, []],
    [`userName eq "${ANONYMISEE.toUpperCase()}"`, []],
    [`emails.value eq "${ANONYMISEE}"`, []],
    ['id eq "u-ancien"', []],
    ['externalId eq "u-ancien"', []],
    ['userName ew "@anonymized.local"', []],
    ['userName ew "ANONYMIZED.LOCAL"', []],
    ['userName co "purged-"', []],
    ['userName sw "purged-"', []],
    ["userName pr", ["u-vivant", "u-suspendu"]],
    ['userName ne "alex.durand@entreprise.example"', ["u-suspendu"]],
    ['id ne "u-vivant"', ["u-suspendu"]],
    ["active eq false", ["u-suspendu"]],
    ["active ne true", ["u-suspendu"]],
    ["displayName pr", ["u-vivant", "u-suspendu"]],
  ])("filtre %s", async (expression, attendus) => {
    expect(await filtre(expression)).toEqual({
      statut: 200,
      total: attendus.length,
      parPage: attendus.length,
      ids: attendus,
    });
  });

  it("le total et les pages ne le comptent pas", async () => {
    expect(await liste("?count=1")).toMatchObject({
      total: 2,
      parPage: 1,
      ids: ["u-vivant"],
    });
    expect(await liste("?startIndex=2&count=1")).toMatchObject({
      total: 2,
      parPage: 1,
      ids: ["u-suspendu"],
    });
    expect(await liste("?startIndex=3&count=5")).toMatchObject({
      total: 2,
      parPage: 0,
      ids: [],
    });
    expect(await liste("?count=0")).toMatchObject({ total: 2, ids: [] });
  });

  it("le total et la page se lisent par la règle", async () => {
    await filtre('userName co "entreprise"');
    const where = scimVisibleUsers("t1", {
      email: { contains: "entreprise", mode: "insensitive" },
    });
    expect(lectures.mock.calls.map(([nom]) => nom).sort()).toEqual([
      "user.count",
      "user.findMany",
    ]);
    for (const [, a] of lectures.mock.calls) {
      expect((a as { where: Filtre }).where).toEqual(where);
    }
  });
});

describe("un compte anonymisé dans GET /scim/v2/Groups", () => {
  async function groupes() {
    const res = await GROUPES(requete("GET", "Groups"));
    const c = await corps(res);
    return {
      statut: res.status,
      total: c.totalResults,
      groupes: (
        c.Resources as { displayName: string; members: { value: string }[] }[]
      ).map((g) => ({
        nom: g.displayName,
        membres: g.members.map((m) => m.value).sort(),
      })),
    };
  }

  it("n'est membre d'aucun groupe, et ne fait pas exister un groupe à lui seul", async () => {
    // « Archives » n'a pour membre qu'un compte anonymisé.
    expect(await groupes()).toEqual({
      statut: 200,
      total: 1,
      groupes: [{ nom: "Comptabilité", membres: ["u-suspendu", "u-vivant"] }],
    });
  });

  it("les membres se lisent par la règle", async () => {
    await groupes();
    expect(lectures.mock.calls).toHaveLength(1);
    const [nom, a] = lectures.mock.calls[0];
    expect(nom).toBe("user.findMany");
    expect((a as { where: Filtre }).where).toEqual(
      scimVisibleUsers("t1", { service: { not: null } }),
    );
  });
});

describe("la personne revient", () => {
  it("son adresse est libre : l'annuaire ne trouve rien, puis crée un compte neuf", async () => {
    const avant = { ...comptes.get("u-ancien")! };

    expect(await filtre(`userName eq "${ADRESSE}"`)).toMatchObject({
      statut: 200,
      total: 0,
    });

    const res = await CREER(
      requete("POST", "Users", {
        schemas: [USER],
        userName: ADRESSE,
        displayName: "Camille Martin",
        active: true,
      }),
    );
    expect(res.status).toBe(201);
    const cree = await corps(res);
    expect(cree.userName).toBe(ADRESSE);
    expect(cree.id).not.toBe("u-ancien");
    expect(comptes.get(String(cree.id))).toMatchObject({
      tenantId: "t1",
      email: ADRESSE,
      isActive: true,
    });

    // La ligne anonymisée n'a pas bougé, et reste hors de la liste.
    expect(comptes.get("u-ancien")).toEqual(avant);
    expect((await liste()).ids).toEqual(["u-vivant", "u-suspendu", cree.id]);
  });
});

// ---------------------------------------------------------------------------
// 2. Le filtre.
// ---------------------------------------------------------------------------

describe("le filtre de lib/scim/visibility.ts", () => {
  const visible = (email: string) =>
    satisfait(
      {
        id: "x",
        tenantId: "t1",
        email,
        name: null,
        role: "LEARNER",
        service: null,
        isActive: false,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      },
      scimVisibleUsers("t1", { id: "x" }),
    );

  // lib/data-retention.ts écrit l'adresse et la reconnaît ; ce filtre la
  // reconnaît en base. Les deux doivent dire la même chose de toute adresse.
  it.each([
    ["purged-cmj1x2y3z0000abcd@anonymized.local", false],
    ["x@anonymized.local", false],
    ["camille.martin@entreprise.example", true],
    ["anonymized.local@entreprise.example", true],
    ["purged-cmj1x2y3z0000abcd@anonymized.local.example", true],
    ["purged-cmj1x2y3z0000abcd@sous.anonymized.local", true],
    ["purged-cmj1x2y3z0000abcd@anonymized.localx", true],
    ["PURGED-CMJ1X2Y3Z0000ABCD@ANONYMIZED.LOCAL", true],
  ])("%s : visible = %s, d'accord avec isAnonymizedEmail", (email, attendu) => {
    expect(visible(email)).toBe(attendu);
    expect(isAnonymizedEmail(email)).toBe(!attendu);
  });

  it("borne toujours la lecture à l'espace de la clé", () => {
    expect(scimVisibleUsers("t1")).toMatchObject({ tenantId: "t1" });
    expect(scimVisibleUsers("t2", { id: "x" })).toMatchObject({
      id: "x",
      tenantId: "t2",
    });
  });

  it("l'emporte sur ce qu'on lui passe", () => {
    const force = scimVisibleUsers("t1", {
      tenantId: "t2",
      NOT: { id: "personne" },
    });
    expect(force).toEqual(scimVisibleUsers("t1"));
  });

  it("aucun filtre de l'annuaire ne porte sur une clé de la règle", () => {
    const cles = Object.keys(scimVisibleUsers("t1")).sort();
    expect(cles).toEqual(["NOT", "tenantId"]);

    const operateurs: SimpleFilter["op"][] = [
      "eq",
      "ne",
      "co",
      "sw",
      "ew",
      "gt",
      "ge",
      "lt",
      "le",
      "pr",
    ];
    const traduits: string[] = [];
    for (const attribute of [
      "userName",
      "emails.value",
      "externalId",
      "id",
      "displayName",
      "active",
      // Ce qu'un annuaire ne doit pas pouvoir viser.
      "tenantId",
      "tenant",
      "NOT",
      "AND",
      "OR",
      "email",
      "role",
      "service",
    ]) {
      for (const op of operateurs) {
        const where = filterToPrismaWhere({ attribute, op, value: "x" });
        if (!where) continue;
        traduits.push(`${attribute} ${op}`);
        for (const cle of Object.keys(where)) {
          expect(cles, `${attribute} ${op}`).not.toContain(cle);
        }
      }
    }
    // La boucle a bien lu des filtres, et aucun sur ce qui est interdit.
    expect(traduits.length).toBeGreaterThan(20);
    expect(
      traduits.filter((t) =>
        /^(tenantId|tenant|NOT|AND|OR|email|role|service) /.test(t),
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 3. La règle, lue dans les sources.
// ---------------------------------------------------------------------------

const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const LA_REGLE = "lib/scim/visibility.ts";

/** Les sources de SCIM, hors tests, avec leur texte sans commentaires. */
function sources(): { fichier: string; code: string }[] {
  const resultat: { fichier: string; code: string }[] = [];
  const parcourir = (d: string) => {
    for (const entree of readdirSync(d)) {
      const chemin = path.join(d, entree);
      if (statSync(chemin).isDirectory()) {
        parcourir(chemin);
      } else if (
        /\.tsx?$/.test(entree) &&
        !/\.(test|spec)\.tsx?$/.test(entree)
      ) {
        resultat.push({
          fichier: path.relative(RACINE, chemin).split(path.sep).join("/"),
          code: readFileSync(chemin, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^\s*\/\/.*$/gm, ""),
        });
      }
    }
  };
  for (const dossier of ["app/scim", "lib/scim"]) {
    parcourir(path.join(RACINE, dossier));
  }
  return resultat.sort((a, b) =>
    a.fichier < b.fichier ? -1 : a.fichier > b.fichier ? 1 : 0,
  );
}

describe("la règle, lue dans les sources", () => {
  const lus = sources();
  // Toute lecture de la table des comptes, quelle que soit sa méthode.
  const LECTURE =
    /\buser\s*\.\s*(findFirst|findFirstOrThrow|findMany|findUnique|findUniqueOrThrow|count|aggregate|groupBy)\s*\(/g;
  const lecturesDe = (code: string) =>
    [...code.matchAll(LECTURE)].map((m) => ({
      methode: m[1],
      avant: code.slice(0, m.index),
      suite: code.slice(m.index + m[0].length, m.index + m[0].length + 80),
    }));

  it("lit bien les sources", () => {
    expect(lus.map((s) => s.fichier)).toEqual(
      expect.arrayContaining([
        LA_REGLE,
        "app/scim/v2/Groups/route.ts",
        "app/scim/v2/Users/[id]/route.ts",
        "app/scim/v2/Users/route.ts",
      ]),
    );
  });

  it("les lectures de comptes des routes SCIM sont celles-ci", () => {
    // Une lecture nouvelle s'ajoute ici, avec son essai dans la partie 1.
    const inventaire = Object.fromEntries(
      lus
        .map((s): [string, string[]] => [
          s.fichier,
          lecturesDe(s.code).map((l) => l.methode),
        ])
        .filter(([, methodes]) => methodes.length > 0),
    );
    expect(inventaire).toEqual({
      "app/scim/v2/Groups/route.ts": ["findMany"],
      "app/scim/v2/Users/[id]/route.ts": ["findFirst"],
      "app/scim/v2/Users/route.ts": ["count", "findMany", "findUnique"],
    });
  });

  it("chacune passe par la règle, sauf le contrôle d'unicité de la création", () => {
    const hors: string[] = [];
    for (const s of lus) {
      for (const l of lecturesDe(s.code)) {
        if (l.methode === "findUnique") continue;
        const directe = /^\{\s*where:\s*scimVisibleUsers\(/.test(l.suite);
        // `where` seul : la variable la plus proche au-dessus de la lecture
        // doit être posée par la règle, et ne plus changer.
        const posee = [
          ...l.avant.matchAll(/\b(const|let|var)\s+where\s*=\s*(\S{0,17})/g),
        ].at(-1);
        const parVariable =
          /^\{\s*where\s*[,}]/.test(l.suite) &&
          posee?.[1] === "const" &&
          posee[2] === "scimVisibleUsers(";
        if (!directe && !parVariable) hors.push(`${s.fichier} : ${l.methode}`);
      }
    }
    expect(hors).toEqual([]);
  });

  it("le contrôle d'unicité ne lit que l'adresse demandée", () => {
    const creation = lus.find(
      (s) => s.fichier === "app/scim/v2/Users/route.ts",
    );
    const unicite = lecturesDe(creation?.code ?? "").filter(
      (l) => l.methode === "findUnique",
    );
    expect(unicite).toHaveLength(1);
    expect(unicite[0].suite).toMatch(
      /^\{\s*where:\s*\{\s*email:\s*data\.email\s*\}/,
    );
  });

  it("la règle n'est écrite qu'à un endroit", () => {
    expect(
      lus
        .filter((s) => s.code.includes("anonymized.local"))
        .map((s) => s.fichier),
    ).toEqual([LA_REGLE]);
    expect(
      lus
        .filter((s) => /\bscimVisibleUsers\s*\(/.test(s.code))
        .map((s) => s.fichier),
    ).toEqual([
      "app/scim/v2/Groups/route.ts",
      "app/scim/v2/Users/[id]/route.ts",
      "app/scim/v2/Users/route.ts",
      LA_REGLE,
    ]);
  });
});

// ---------------------------------------------------------------------------
// 4. La page publique.
// ---------------------------------------------------------------------------

describe("page /integrations/scim : les comptes anonymisés", () => {
  const page = readFileSync(
    path.join(RACINE, "app/integrations/scim/page.tsx"),
    "utf8",
  ).replace(/\s+/g, " ");
  const carte = /Comptes anonymisés([\s\S]*?)<\/ul>/.exec(page)?.[1] ?? "";
  const points = [...carte.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  const codesDe = (texte: string) =>
    [...texte.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1]);
  const point = (amorce: string) =>
    points.find((p) => p.trim().startsWith(amorce)) ?? "";

  it("la carte est lue", () => {
    expect(points).toHaveLength(4);
  });

  it("annonce 404 pour les méthodes que la route porte, et elles le rendent", async () => {
    const annonce = point("Toute demande qui le vise par son identifiant");
    expect(annonce).toContain("erreur 404, comme un identifiant inconnu");
    const methodes = codesDe(annonce).filter((c) => !c.includes("/"));
    // Les méthodes que le module de la route exporte, ni plus ni moins.
    expect([...methodes].sort()).toEqual(
      Object.keys(parIdentifiant)
        .filter((nom) => /^[A-Z]+$/.test(nom))
        .sort(),
    );
    for (const methode of methodes) {
      const joues = PAR_IDENTIFIANT.filter(([nom]) => nom.startsWith(methode));
      expect(joues.length, methode).toBeGreaterThan(0);
      for (const [nom, appeler] of joues) {
        expect((await appeler("u-ancien")).status, nom).toBe(404);
      }
    }
  });

  it("annonce son absence de la liste et des groupes, et c'est vrai", async () => {
    const annonce = point("Toute demande qui le vise par son identifiant");
    expect(codesDe(annonce).filter((c) => c.includes("/"))).toEqual([
      "GET /scim/v2/Users",
      "GET /scim/v2/Groups",
    ]);
    expect(annonce).toContain("quel que soit le filtre");
    expect((await liste()).ids).not.toContain("u-ancien");
    const res = await GROUPES(requete("GET", "Groups"));
    expect(JSON.stringify(await corps(res))).not.toContain("u-ancien");
  });

  it("annonce un compte neuf par une création ordinaire, et la création passe", async () => {
    const annonce = point("Si la personne revient");
    expect(codesDe(annonce)).toEqual(["POST"]);
    expect(annonce).toContain("son compte se recrée à neuf");
    const res = await CREER(
      requete("POST", "Users", { schemas: [USER], userName: ADRESSE }),
    );
    expect(res.status).toBe(201);
    expect((await corps(res)).id).not.toBe("u-ancien");
  });

  it("dit d'où vient ce qu'elle avance sur les annuaires", () => {
    // Rien n'a été essayé contre un annuaire réel : la page le dit en tête,
    // et ce point ne rapporte que la documentation des éditeurs. Il ne dit
    // pas ce que fait l'annuaire, seulement ce que ces documentations
    // contiennent.
    expect(page).toContain(
      "elles n'ont été essayées contre aucun annuaire réel",
    );
    const rapporte = point("D'après leurs documentations");
    expect(codesDe(rapporte)).toEqual([
      "InvalidAnchor",
      "No user returned for user",
    ]);
    expect(rapporte).toContain(
      "Ces documentations ne décrivent aucune recréation automatique du compte : elles donnent un geste à faire.",
    );
    expect(point("Si la personne revient")).toContain(
      "le geste que décrit la documentation de votre annuaire",
    );
  });
});
