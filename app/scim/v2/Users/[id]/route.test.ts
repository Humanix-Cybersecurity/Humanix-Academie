// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Test de CONTRAT de /scim/v2/Users/{id} : la VRAIE route, une base simulee.
//
// Les corps de requete sont ceux que les annuaires envoient, recopies de
// leur documentation publique (lue le 2026-12-01) :
//   - RFC 7644, section 3.5.2 : "The body of an HTTP PATCH request MUST
//     contain the attribute "Operations"" ;
//   - Microsoft Entra ID, sans l'option aadOptscim062020 : "op": "Replace",
//     "path": "active", "value": "False" (une CHAINE) ; avec l'option :
//     "replace" et false ;
//   - Okta : pas de "path", "value": { "active": false }.
//
// Cette route n'avait aucun test. De la v1.0.0 a la v1.18.0 elle a lu une cle
// "Operations" ecrite avec un accent : tout PATCH standard recevait 400, et
// aucun annuaire ne pouvait desactiver un compte par ce chemin.
//
// Le calcul du changement se teste a part : lib/scim/mapper.test.ts.

import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
// On remplace la verification de la cle, pas la lecture de ses portees.
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
// La suppression d'un compte a sa porte, qui a ses propres tests
// (lib/suppression-compte.test.ts) : ici on verifie que la route la prend.
const suppression = vi.fn();
vi.mock("@/lib/suppression-compte", () => ({
  supprimerCompte: async (id: string) => {
    suppression(id);
    comptes.delete(id);
  },
}));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));

// Le journal d'audit de la console (/admin/audit) : on garde les vraies
// actions, on n'ecrit pas en base.
const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
  AuditActions: new Proxy({}, { get: (_cible, nom) => nom }),
}));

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

const comptes = new Map<string, Compte>();
const lectures = vi.fn();
const ecritures = vi.fn();
const journal = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: async (a: { where: { id: string; tenantId: string } }) => {
        lectures(a);
        const c = comptes.get(a.where.id);
        return c && c.tenantId === a.where.tenantId ? { ...c } : null;
      },
      update: async (a: { where: { id: string }; data: Partial<Compte> }) => {
        ecritures(a);
        const c = comptes.get(a.where.id);
        if (!c) throw new Error("compte introuvable");
        Object.assign(c, a.data, {
          updatedAt: new Date("2026-12-01T10:00:00Z"),
        });
        return { ...c };
      },
      delete: async (a: { where: { id: string } }) => {
        ecritures(a);
        comptes.delete(a.where.id);
        return {};
      },
    },
    event: {
      create: (a: unknown) => {
        journal(a);
        return Promise.resolve({});
      },
    },
  },
}));

import { DELETE, GET, PATCH, PUT } from "./route";

// Une cle qui ecrit par SCIM (creee par un ADMIN) et une cle de lecture.
const CLE_SCIM = {
  ok: true,
  tenantId: "t1",
  apiKeyId: "k1",
  scopes: ["read", "scim"],
};
const CLE_DE_LECTURE = { ...CLE_SCIM, apiKeyId: "k2", scopes: ["read"] };

const PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
const ERREUR = "urn:ietf:params:scim:api:messages:2.0:Error";
const EXT = "urn:humanix:scim:schemas:extension:User:1.0";

function requete(methode: string, id: string, corps?: unknown, suite = "") {
  return new Request(`http://test/scim/v2/Users/${id}${suite}`, {
    method: methode,
    headers: {
      authorization: "Bearer hxa_x",
      "content-type": "application/scim+json",
    },
    body:
      corps === undefined
        ? undefined
        : typeof corps === "string"
          ? corps
          : JSON.stringify(corps),
  });
}

const contexte = (id: string) => ({ params: Promise.resolve({ id }) });

const patch = (id: string, corps: unknown) =>
  PATCH(requete("PATCH", id, corps), contexte(id));

const operations = (...ops: unknown[]) => ({
  schemas: [PATCH_OP],
  Operations: ops,
});

type Reponse = {
  schemas: string[];
  id?: string;
  active?: boolean;
  status?: string;
  scimType?: string;
  detail?: string;
  [cle: string]: unknown;
};

async function lire(res: Response): Promise<Reponse> {
  return (await res.json()) as Reponse;
}

/** Les types d'evenement ecrits au journal, dans l'ordre. */
function evenements(): string[] {
  return journal.mock.calls.map(
    (appel) => (appel[0] as { data: { type: string } }).data.type,
  );
}

/** Les actions ecrites au journal d'audit, dans l'ordre. */
function actionsAuditees(): string[] {
  return audit.mock.calls.map(
    (appel) => (appel[0] as { action: string }).action,
  );
}

beforeEach(() => {
  suppression.mockReset();
  auth.mockReset();
  auth.mockResolvedValue(CLE_SCIM);
  lectures.mockReset();
  ecritures.mockReset();
  journal.mockReset();
  audit.mockReset();
  comptes.clear();
  const base = {
    role: "LEARNER",
    createdAt: new Date("2026-01-05T08:00:00Z"),
    updatedAt: new Date("2026-01-05T08:00:00Z"),
  };
  comptes.set("u1", {
    ...base,
    id: "u1",
    tenantId: "t1",
    email: "camille@entreprise.example",
    name: "Camille Martin",
    service: "Comptabilite",
    isActive: true,
  });
  comptes.set("u2", {
    ...base,
    id: "u2",
    tenantId: "t1",
    email: "dominique@entreprise.example",
    name: "Dominique Petit",
    service: null,
    isActive: false,
  });
  comptes.set("admin", {
    ...base,
    id: "admin",
    tenantId: "t1",
    email: "direction@entreprise.example",
    name: "Claude Morel",
    role: "ADMIN",
    service: "Direction",
    isActive: true,
  });
  comptes.set("operateur", {
    ...base,
    id: "operateur",
    tenantId: "t1",
    email: "operateur@plateforme.example",
    name: "Operateur",
    role: "SUPERADMIN",
    service: null,
    isActive: true,
  });
  comptes.set("autre", {
    ...base,
    id: "autre",
    tenantId: "t2",
    email: "alex@autre.example",
    name: "Alex Durand",
    service: null,
    isActive: true,
  });
});

describe("PATCH /scim/v2/Users/{id} : desactivation par l'annuaire", () => {
  it.each([
    [
      "RFC 7644, section 3.5.2",
      operations({ op: "replace", path: "active", value: false }),
    ],
    [
      'Microsoft Entra ID, sans l\'option (chaine "False")',
      operations({ op: "Replace", path: "active", value: "False" }),
    ],
    [
      "Microsoft Entra ID, avec l'option",
      operations({ op: "replace", path: "active", value: false }),
    ],
    [
      "Okta (sans path)",
      operations({ op: "replace", value: { active: false } }),
    ],
    [
      "le connecteur Lucca du depot",
      operations(
        { op: "replace", path: "active", value: false },
        { op: "replace", path: `${EXT}:service`, value: "Direction" },
      ),
    ],
    ["op remove", operations({ op: "remove", path: "active" })],
  ])("%s", async (_nom, corps) => {
    const res = await patch("u1", corps);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/scim+json");
    const j = await lire(res);
    expect(j.id).toBe("u1");
    expect(j.active).toBe(false);
    expect(comptes.get("u1")?.isActive).toBe(false);
    expect(actionsAuditees()).toEqual(["USER_SUSPENDED"]);
  });

  it("la trace d'audit dit qui, par quelle cle et par quelle methode", async () => {
    await patch(
      "u1",
      operations({ op: "replace", path: "active", value: false }),
    );
    expect(audit.mock.calls[0][0]).toEqual({
      action: "USER_SUSPENDED",
      tenantId: "t1",
      target: {
        type: "user",
        id: "u1",
        label: "camille@entreprise.example",
      },
      message: "Par l'annuaire (SCIM PATCH)",
      metadata: { source: "scim", method: "PATCH", apiKeyId: "k1" },
    });
  });

  it.each([
    ['Microsoft Entra ID, chaine "True"', "True"],
    ["booleen", true],
  ])("reactive un compte (%s) et le trace", async (_nom, valeur) => {
    const res = await patch(
      "u2",
      operations({ op: "Replace", path: "active", value: valeur }),
    );
    expect(res.status).toBe(200);
    expect((await lire(res)).active).toBe(true);
    expect(comptes.get("u2")?.isActive).toBe(true);
    expect(actionsAuditees()).toEqual(["USER_ACTIVATED"]);
  });

  it("ne trace rien quand l'etat d'activation ne change pas", async () => {
    const res = await patch(
      "u1",
      operations(
        { op: "replace", path: "active", value: true },
        { op: "replace", path: `${EXT}:service`, value: "Direction" },
      ),
    );
    expect(res.status).toBe(200);
    expect(comptes.get("u1")).toMatchObject({
      isActive: true,
      service: "Direction",
    });
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("PATCH /scim/v2/Users/{id} : la forme de la requete", () => {
  it("lit la cle sans tenir compte de la casse (RFC 7643, section 2.1)", async () => {
    const res = await patch("u1", {
      schemas: [PATCH_OP],
      operations: [{ op: "replace", path: "active", value: false }],
    });
    expect(res.status).toBe(200);
    expect(comptes.get("u1")?.isActive).toBe(false);
  });

  it.each(["REPLACE", "Replace", "replace", "Add", "add"])(
    "accepte op = %s",
    async (op) => {
      const res = await patch(
        "u1",
        operations({ op, path: "displayName", value: "Camille Bernard" }),
      );
      expect(res.status).toBe(200);
      expect(comptes.get("u1")?.name).toBe("Camille Bernard");
    },
  );

  it("refuse la cle accentuee que la route lisait de la v1.0.0 a la v1.18.0", async () => {
    const res = await patch("u1", {
      schemas: [PATCH_OP],
      ["Opérations"]: [{ op: "replace", path: "active", value: false }],
    });
    expect(res.status).toBe(400);
    expect(comptes.get("u1")?.isActive).toBe(true);
    expect(ecritures).not.toHaveBeenCalled();
  });

  it.each([
    ["sans le tableau", { schemas: [PATCH_OP] }],
    ["tableau vide", { schemas: [PATCH_OP], Operations: [] }],
    ["autre chose qu'un tableau", { schemas: [PATCH_OP], Operations: "x" }],
    ["corps null", null],
    ["corps qui est un tableau", [{ op: "replace" }]],
    ["JSON illisible", "{"],
  ])("400 invalidSyntax : %s", async (_nom, corps) => {
    const res = await patch("u1", corps);
    expect(res.status).toBe(400);
    const j = await lire(res);
    expect(j.schemas).toEqual([ERREUR]);
    expect(j.status).toBe("400");
    expect(j.scimType).toBe("invalidSyntax");
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    ["operation sans op", [{ path: "active", value: false }]],
    ["op qui n'est pas une chaine", [{ op: 3, path: "active", value: false }]],
    ["op inconnue", [{ op: "move", path: "active", value: false }]],
    ["op test", [{ op: "test", path: "active", value: false }]],
    ["operation null", [null]],
    ["path qui n'est pas une chaine", [{ op: "replace", path: 1, value: 0 }]],
  ])("400 invalidSyntax : %s", async (_nom, ops) => {
    const res = await patch("u1", { schemas: [PATCH_OP], Operations: ops });
    expect(res.status).toBe(400);
    expect((await lire(res)).scimType).toBe("invalidSyntax");
    expect(comptes.get("u1")?.isActive).toBe(true);
    expect(ecritures).not.toHaveBeenCalled();
  });

  it.each([
    ["chaine quelconque", { op: "replace", path: "active", value: "oui" }],
    ["nombre", { op: "replace", path: "active", value: 0 }],
    ["null", { op: "replace", path: "active", value: null }],
    ["valeur absente", { op: "replace", path: "active" }],
    ["sans path, chaine", { op: "replace", value: { active: "non" } }],
  ])(
    "400 invalidValue quand active n'est ni vrai ni faux : %s",
    async (_nom, op) => {
      const res = await patch("u1", operations(op));
      expect(res.status).toBe(400);
      expect((await lire(res)).scimType).toBe("invalidValue");
      expect(comptes.get("u1")?.isActive).toBe(true);
      expect(ecritures).not.toHaveBeenCalled();
    },
  );

  it("n'applique rien quand une seule operation du lot est refusee", async () => {
    const res = await patch(
      "u1",
      operations(
        { op: "replace", path: "displayName", value: "Camille Bernard" },
        { op: "replace", path: "active", value: "peut-etre" },
      ),
    );
    expect(res.status).toBe(400);
    expect(comptes.get("u1")?.name).toBe("Camille Martin");
    expect(ecritures).not.toHaveBeenCalled();
  });

  it("les messages d'erreur restent en ASCII (ils voyagent dans un protocole)", async () => {
    const corps: unknown[] = [
      { schemas: [PATCH_OP] },
      operations({ op: "move", path: "active" }),
      operations({ op: "replace", path: "active", value: "oui" }),
      "{",
    ];
    for (const c of corps) {
      const j = await lire(await patch("u1", c));
      expect(j.detail).toMatch(/^[\x20-\x7e]+$/);
    }
  });

  it("ignore un chemin qu'il ne connait pas et applique le reste", async () => {
    const res = await patch(
      "u1",
      operations(
        { op: "Add", path: "name.givenName", value: "Camille" },
        { op: "Replace", path: "active", value: "False" },
      ),
    );
    expect(res.status).toBe(200);
    expect(comptes.get("u1")).toMatchObject({
      name: "Camille Martin",
      isActive: false,
    });
  });

  it("rend la ressource telle quelle, sans ecrire, quand rien ne change", async () => {
    const res = await patch(
      "u1",
      operations({ op: "Add", path: "name.givenName", value: "Camille" }),
    );
    expect(res.status).toBe(200);
    expect((await lire(res)).active).toBe(true);
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("/scim/v2/Users/{id} : cloisonnement et authentification", () => {
  const desactiver = operations({
    op: "replace",
    path: "active",
    value: false,
  });

  it("404 sur le compte d'une autre organisation, pour les quatre methodes", async () => {
    const reponses = [
      await GET(requete("GET", "autre"), contexte("autre")),
      await PUT(
        requete("PUT", "autre", { userName: "x@autre.example" }),
        contexte("autre"),
      ),
      await patch("autre", desactiver),
      await DELETE(requete("DELETE", "autre"), contexte("autre")),
    ];
    expect(reponses.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(comptes.get("autre")).toMatchObject({
      isActive: true,
      email: "alex@autre.example",
    });
    expect(ecritures).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("cherche toujours le compte dans l'organisation de la cle", async () => {
    await patch("u1", desactiver);
    expect(lectures).toHaveBeenCalledWith({
      where: { id: "u1", tenantId: "t1" },
    });
  });

  it("rend le refus de la cle sans lire la base", async () => {
    auth.mockResolvedValue({ ok: false, error: "invalid_token", status: 401 });
    const res = await patch("u1", desactiver);
    expect(res.status).toBe(401);
    expect((await lire(res)).schemas).toEqual([ERREUR]);
    expect(lectures).not.toHaveBeenCalled();
    expect(comptes.get("u1")?.isActive).toBe(true);
  });

  it("rend le refus d'offre (402) tel que la cle le donne", async () => {
    auth.mockResolvedValue({ ok: false, error: "plan_required", status: 402 });
    expect((await patch("u1", desactiver)).status).toBe(402);
  });
});

describe("GET, PUT et DELETE /scim/v2/Users/{id}", () => {
  it("GET rend la ressource SCIM du compte", async () => {
    const res = await GET(requete("GET", "u1"), contexte("u1"));
    expect(res.status).toBe(200);
    const j = await lire(res);
    expect(j).toMatchObject({
      id: "u1",
      userName: "camille@entreprise.example",
      active: true,
      [EXT]: { role: "LEARNER", service: "Comptabilite" },
      meta: { location: "https://essai.example/scim/v2/Users/u1" },
    });
  });

  it.each([
    ["booleen", false],
    ['chaine "False"', "False"],
  ])("PUT avec active = %s desactive et trace", async (_nom, valeur) => {
    const res = await PUT(
      requete("PUT", "u1", {
        userName: "camille@entreprise.example",
        displayName: "Camille Martin",
        active: valeur,
      }),
      contexte("u1"),
    );
    expect(res.status).toBe(200);
    expect((await lire(res)).active).toBe(false);
    expect(comptes.get("u1")?.isActive).toBe(false);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "USER_SUSPENDED",
      target: { type: "user", id: "u1" },
      message: "Par l'annuaire (SCIM PUT)",
      metadata: { method: "PUT", apiKeyId: "k1" },
    });
  });

  it("PUT sans changement d'activation ne trace rien", async () => {
    const res = await PUT(
      requete("PUT", "u1", {
        userName: "camille@entreprise.example",
        displayName: "Camille Bernard",
      }),
      contexte("u1"),
    );
    expect(res.status).toBe(200);
    expect(comptes.get("u1")).toMatchObject({
      name: "Camille Bernard",
      isActive: true,
    });
    expect(audit).not.toHaveBeenCalled();
  });

  it("PUT refuse un corps sans userName", async () => {
    const res = await PUT(
      requete("PUT", "u1", { displayName: "Camille" }),
      contexte("u1"),
    );
    expect(res.status).toBe(400);
    expect((await lire(res)).scimType).toBe("invalidValue");
    expect(ecritures).not.toHaveBeenCalled();
  });

  it("DELETE desactive sans supprimer, et le trace", async () => {
    const res = await DELETE(requete("DELETE", "u1"), contexte("u1"));
    expect(res.status).toBe(204);
    expect(comptes.get("u1")?.isActive).toBe(false);
    expect(suppression).not.toHaveBeenCalled();
    expect(evenements()).toEqual(["user.scim_deactivated"]);
  });

  it("DELETE ?hard=true supprime, et le trace", async () => {
    const res = await DELETE(
      requete("DELETE", "u1", undefined, "?hard=true"),
      contexte("u1"),
    );
    expect(res.status).toBe(204);
    expect(comptes.has("u1")).toBe(false);
    expect(suppression.mock.calls).toEqual([["u1"]]);
    expect(evenements()).toEqual(["user.scim_deleted"]);
  });
});

describe("/scim/v2/Users/{id} : il faut une cle qui ecrit", () => {
  const desactiver = operations({
    op: "replace",
    path: "active",
    value: false,
  });
  const ecrire = (id: string) => [
    () =>
      PUT(
        requete("PUT", id, {
          userName: "x@entreprise.example",
          [EXT]: { role: "ADMIN" },
        }),
        contexte(id),
      ),
    () => patch(id, desactiver),
    () => DELETE(requete("DELETE", id), contexte(id)),
    () => DELETE(requete("DELETE", id, undefined, "?hard=true"), contexte(id)),
  ];

  it.each([
    ["une cle de lecture", CLE_DE_LECTURE],
    [
      "une cle sans portee connue",
      { ok: true, tenantId: "t1", apiKeyId: "k3" },
    ],
    ["une cle a portee vide", { ...CLE_DE_LECTURE, scopes: [] }],
  ])("%s n'ecrit rien : 403 sur PUT, PATCH et DELETE", async (_nom, cle) => {
    auth.mockResolvedValue(cle);
    for (const appel of ecrire("u1")) {
      const res = await appel();
      expect(res.status).toBe(403);
      const j = await lire(res);
      expect(j.schemas).toEqual([ERREUR]);
      expect(j.status).toBe("403");
      expect(j.detail).toMatch(/^[\x20-\x7e]+$/);
    }
    expect(comptes.get("u1")).toMatchObject({
      email: "camille@entreprise.example",
      role: "LEARNER",
      isActive: true,
    });
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
  });

  it("une cle de lecture lit toujours", async () => {
    auth.mockResolvedValue(CLE_DE_LECTURE);
    const res = await GET(requete("GET", "u1"), contexte("u1"));
    expect(res.status).toBe(200);
    expect((await lire(res)).id).toBe("u1");
  });

  it("le refus de portee ne dit pas si le compte existe", async () => {
    auth.mockResolvedValue(CLE_DE_LECTURE);
    const inconnu = await patch("inexistant", desactiver);
    const ailleurs = await patch("autre", desactiver);
    expect([inconnu.status, ailleurs.status]).toEqual([403, 403]);
    expect(lectures).not.toHaveBeenCalled();
  });
});

describe("/scim/v2/Users/{id} : un compte SUPERADMIN ne se gere pas par SCIM", () => {
  it("403 sur PUT, PATCH et DELETE, meme avec une cle qui ecrit", async () => {
    const reponses = [
      await PUT(
        requete("PUT", "operateur", { userName: "x@entreprise.example" }),
        contexte("operateur"),
      ),
      await patch(
        "operateur",
        operations({ op: "replace", path: "active", value: false }),
      ),
      await patch(
        "operateur",
        operations({ op: "replace", path: "userName", value: "x@y.example" }),
      ),
      await DELETE(requete("DELETE", "operateur"), contexte("operateur")),
      await DELETE(
        requete("DELETE", "operateur", undefined, "?hard=true"),
        contexte("operateur"),
      ),
    ];
    expect(reponses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    expect(comptes.get("operateur")).toMatchObject({
      email: "operateur@plateforme.example",
      role: "SUPERADMIN",
      isActive: true,
    });
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("la lecture reste permise", async () => {
    const res = await GET(requete("GET", "operateur"), contexte("operateur"));
    expect(res.status).toBe(200);
  });

  it("un compte ADMIN, lui, se desactive par l'annuaire", async () => {
    const res = await patch(
      "admin",
      operations({ op: "Replace", path: "active", value: "False" }),
    );
    expect(res.status).toBe(200);
    expect(comptes.get("admin")?.isActive).toBe(false);
    expect(actionsAuditees()).toEqual(["USER_SUSPENDED"]);
  });
});

describe("/scim/v2/Users/{id} : le journal d'audit des ecritures", () => {
  it("un changement de role par PATCH est journalise, avec l'avant et l'apres", async () => {
    await patch(
      "u1",
      operations({ op: "replace", path: `${EXT}:role`, value: "ADMIN" }),
    );
    expect(comptes.get("u1")?.role).toBe("ADMIN");
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toEqual({
      action: "USER_ROLE_CHANGED",
      tenantId: "t1",
      target: {
        type: "user",
        id: "u1",
        label: "camille@entreprise.example",
      },
      message: "Role: LEARNER -> ADMIN, par l'annuaire (SCIM PATCH)",
      metadata: {
        source: "scim",
        method: "PATCH",
        apiKeyId: "k1",
        from: "LEARNER",
        to: "ADMIN",
      },
    });
  });

  it("un changement de role par PUT est journalise", async () => {
    await PUT(
      requete("PUT", "u1", {
        userName: "camille@entreprise.example",
        [EXT]: { role: "MANAGER" },
      }),
      contexte("u1"),
    );
    expect(actionsAuditees()).toEqual(["USER_ROLE_CHANGED"]);
    expect(audit.mock.calls[0][0]).toMatchObject({
      metadata: { from: "LEARNER", to: "MANAGER", method: "PUT" },
    });
  });

  it("un role inchange ne laisse pas de ligne", async () => {
    await patch(
      "u1",
      operations({ op: "replace", path: `${EXT}:role`, value: "LEARNER" }),
    );
    expect(audit).not.toHaveBeenCalled();
  });

  it("un changement d'adresse est journalise, avec l'avant et l'apres", async () => {
    await patch(
      "u1",
      operations({
        op: "replace",
        path: "userName",
        value: "c.martin@entreprise.example",
      }),
    );
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "USER_UPDATED",
      target: { type: "user", id: "u1", label: "c.martin@entreprise.example" },
      metadata: {
        field: "email",
        from: "camille@entreprise.example",
        to: "c.martin@entreprise.example",
        method: "PATCH",
        apiKeyId: "k1",
      },
    });
  });

  it("role, adresse et activation changes ensemble : trois lignes", async () => {
    await patch(
      "u1",
      operations(
        { op: "replace", path: `${EXT}:role`, value: "RSSI" },
        { op: "replace", path: "userName", value: "cm@entreprise.example" },
        { op: "replace", path: "active", value: false },
      ),
    );
    expect(actionsAuditees().sort()).toEqual([
      "USER_ROLE_CHANGED",
      "USER_SUSPENDED",
      "USER_UPDATED",
    ]);
  });

  it("un changement de nom ou de service ne remplit pas le journal", async () => {
    await patch(
      "u1",
      operations(
        { op: "replace", path: "displayName", value: "Camille Bernard" },
        { op: "replace", path: `${EXT}:service`, value: "Direction" },
      ),
    );
    expect(audit).not.toHaveBeenCalled();
  });

  it("DELETE journalise la suspension, et rien si le compte l'etait deja", async () => {
    await DELETE(requete("DELETE", "u1"), contexte("u1"));
    expect(actionsAuditees()).toEqual(["USER_SUSPENDED"]);
    expect(audit.mock.calls[0][0]).toMatchObject({
      message: "Par l'annuaire (SCIM DELETE)",
      metadata: { method: "DELETE", apiKeyId: "k1" },
    });
    audit.mockReset();
    await DELETE(requete("DELETE", "u2"), contexte("u2"));
    expect(audit).not.toHaveBeenCalled();
  });

  it("DELETE ?hard=true journalise la suppression", async () => {
    await DELETE(
      requete("DELETE", "u1", undefined, "?hard=true"),
      contexte("u1"),
    );
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "USER_DELETED",
      target: { type: "user", id: "u1", label: "camille@entreprise.example" },
      metadata: { source: "scim", method: "DELETE", apiKeyId: "k1" },
    });
  });
});

describe("PUT /scim/v2/Users/{id} : ce qui n'est pas envoye n'est pas retire", () => {
  // Un annuaire qui ne connait pas l'extension Humanix (c'est le cas par
  // defaut) envoie un PUT sans role, sans service. Lu comme a la creation,
  // ce PUT retrogradait un ADMIN en LEARNER et reactivait un compte suspendu.
  it("sans l'extension Humanix, le role et le service restent", async () => {
    const res = await PUT(
      requete("PUT", "admin", {
        userName: "direction@entreprise.example",
        displayName: "Claude Morel-Petit",
        active: true,
      }),
      contexte("admin"),
    );
    expect(res.status).toBe(200);
    expect(comptes.get("admin")).toMatchObject({
      name: "Claude Morel-Petit",
      role: "ADMIN",
      service: "Direction",
      isActive: true,
    });
    expect(audit).not.toHaveBeenCalled();
  });

  it("sans active, un compte suspendu le reste", async () => {
    const res = await PUT(
      requete("PUT", "u2", { userName: "dominique@entreprise.example" }),
      contexte("u2"),
    );
    expect(res.status).toBe(200);
    expect((await lire(res)).active).toBe(false);
    expect(comptes.get("u2")?.isActive).toBe(false);
    expect(audit).not.toHaveBeenCalled();
  });

  it("avec l'extension, le role et le service sont remplaces", async () => {
    await PUT(
      requete("PUT", "u1", {
        userName: "camille@entreprise.example",
        [EXT]: { role: "MANAGER", service: "Achats" },
      }),
      contexte("u1"),
    );
    expect(comptes.get("u1")).toMatchObject({
      role: "MANAGER",
      service: "Achats",
    });
  });

  it("l'extension peut ne porter que le service", async () => {
    await PUT(
      requete("PUT", "admin", {
        userName: "direction@entreprise.example",
        [EXT]: { service: "Comite de direction" },
      }),
      contexte("admin"),
    );
    expect(comptes.get("admin")).toMatchObject({
      role: "ADMIN",
      service: "Comite de direction",
    });
  });
});
