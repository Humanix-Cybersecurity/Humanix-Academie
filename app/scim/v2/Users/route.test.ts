// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Test de CONTRAT de /scim/v2/Users : la VRAIE route, une base simulee.
// Lire la liste demande une cle valide ; CREER un compte demande une cle qui
// ecrit par SCIM, et laisse une ligne au journal d'audit.

import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));
const parcours = vi.fn();
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: async (...a: unknown[]) => parcours(...a),
}));

const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
  AuditActions: new Proxy({}, { get: (_cible, nom) => nom }),
}));

type Compte = Record<string, unknown> & { id: string; email: string };
const comptes: Compte[] = [];
const journal = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      // Egalite STRICTE sur l'adresse, comme la base : c'est a la route de
      // chercher en minuscules.
      count: async (a: { where: { tenantId: string; email?: string } }) =>
        comptes.filter(
          (c) =>
            c.tenantId === a.where.tenantId &&
            (a.where.email === undefined || c.email === a.where.email),
        ).length,
      findMany: async (a: { where: { tenantId: string; email?: string } }) =>
        comptes.filter(
          (c) =>
            c.tenantId === a.where.tenantId &&
            (a.where.email === undefined || c.email === a.where.email),
        ),
      findUnique: async (a: { where: { email: string } }) =>
        comptes.find((c) => c.email === a.where.email) ?? null,
      create: async (a: { data: Record<string, unknown> }) => {
        const c: Compte = {
          createdAt: new Date("2026-12-01T10:00:00Z"),
          updatedAt: new Date("2026-12-01T10:00:00Z"),
          ...a.data,
          id: `u${comptes.length + 1}`,
          email: String(a.data.email),
        };
        comptes.push(c);
        return c;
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

import { GET, POST } from "./route";

const ERREUR = "urn:ietf:params:scim:api:messages:2.0:Error";
const EXT = "urn:humanix:scim:schemas:extension:User:1.0";
const CLE_SCIM = {
  ok: true,
  tenantId: "t1",
  apiKeyId: "k1",
  scopes: ["read", "scim"],
};
const CLE_DE_LECTURE = { ...CLE_SCIM, apiKeyId: "k2", scopes: ["read"] };

const creer = (corps: unknown) =>
  POST(
    new Request("http://test/scim/v2/Users", {
      method: "POST",
      headers: {
        authorization: "Bearer hxa_x",
        "content-type": "application/scim+json",
      },
      body: JSON.stringify(corps),
    }),
  );

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue(CLE_SCIM);
  audit.mockReset();
  journal.mockReset();
  parcours.mockReset();
  comptes.length = 0;
  comptes.push({
    id: "u0",
    tenantId: "t1",
    email: "camille@entreprise.example",
    name: "Camille Martin",
    role: "LEARNER",
    service: null,
    isActive: true,
    createdAt: new Date("2026-01-05T08:00:00Z"),
    updatedAt: new Date("2026-01-05T08:00:00Z"),
  });
});

describe("POST /scim/v2/Users", () => {
  it("cree le compte dans l'organisation de la cle", async () => {
    const res = await creer({
      userName: "dominique@entreprise.example",
      displayName: "Dominique Petit",
      active: true,
      [EXT]: { role: "MANAGER", service: "Achats" },
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toBe(
      "https://essai.example/scim/v2/Users/u2",
    );
    expect(comptes[1]).toMatchObject({
      tenantId: "t1",
      email: "dominique@entreprise.example",
      role: "MANAGER",
      service: "Achats",
      isActive: true,
    });
    expect(parcours).toHaveBeenCalledWith("u2", "t1");
  });

  it("ecrit la creation au journal d'audit, avec le role donne et la cle", async () => {
    await creer({
      userName: "dominique@entreprise.example",
      [EXT]: { role: "ADMIN" },
    });
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toEqual({
      action: "USER_CREATED",
      tenantId: "t1",
      target: {
        type: "user",
        id: "u2",
        label: "dominique@entreprise.example",
      },
      message: "Par l'annuaire (SCIM POST)",
      metadata: {
        source: "scim",
        method: "POST",
        apiKeyId: "k1",
        role: "ADMIN",
      },
    });
  });

  it.each([
    ["une cle de lecture", CLE_DE_LECTURE],
    [
      "une cle sans portee connue",
      { ok: true, tenantId: "t1", apiKeyId: "k3" },
    ],
  ])("%s ne cree aucun compte : 403", async (_nom, cle) => {
    auth.mockResolvedValue(cle);
    const res = await creer({
      userName: "dominique@entreprise.example",
      [EXT]: { role: "ADMIN" },
    });
    expect(res.status).toBe(403);
    const j = (await res.json()) as { schemas: string[]; status: string };
    expect(j.schemas).toEqual([ERREUR]);
    expect(j.status).toBe("403");
    expect(comptes).toHaveLength(1);
    expect(audit).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
    expect(parcours).not.toHaveBeenCalled();
  });

  it("ne donne jamais SUPERADMIN", async () => {
    await creer({
      userName: "dominique@entreprise.example",
      [EXT]: { role: "SUPERADMIN" },
    });
    expect(comptes[1].role).toBe("LEARNER");
  });

  it("409 sur une adresse deja prise, sans rien journaliser", async () => {
    const res = await creer({ userName: "camille@entreprise.example" });
    expect(res.status).toBe(409);
    expect(comptes).toHaveLength(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it("rend le refus de la cle (401) sans rien creer", async () => {
    auth.mockResolvedValue({ ok: false, error: "invalid_token", status: 401 });
    const res = await creer({ userName: "dominique@entreprise.example" });
    expect(res.status).toBe(401);
    expect(comptes).toHaveLength(1);
  });
});

describe("POST et GET /scim/v2/Users : la casse de l'adresse", () => {
  it("enregistre l'adresse en minuscules, celle que la connexion cherchera", async () => {
    const res = await creer({ userName: "Dominique.PETIT@Entreprise.Example" });
    expect(res.status).toBe(201);
    expect(comptes[1].email).toBe("dominique.petit@entreprise.example");
    const j = (await res.json()) as { userName: string };
    expect(j.userName).toBe("dominique.petit@entreprise.example");
  });

  it("409 sur la meme adresse ecrite avec une autre casse : pas de doublon", async () => {
    const res = await creer({ userName: "CAMILLE@Entreprise.Example" });
    expect(res.status).toBe(409);
    expect(comptes).toHaveLength(1);
  });

  it("le filtre d'un annuaire trouve le compte quelle que soit la casse", async () => {
    const res = await GET(
      new Request(
        `http://test/scim/v2/Users?filter=${encodeURIComponent('userName eq "Camille@Entreprise.EXAMPLE"')}`,
        { headers: { authorization: "Bearer hxa_x" } },
      ),
    );
    const j = (await res.json()) as { Resources: { userName: string }[] };
    expect(j.Resources.map((r) => r.userName)).toEqual([
      "camille@entreprise.example",
    ]);
  });
});

describe("GET /scim/v2/Users", () => {
  it("une cle de lecture lit la liste de son organisation", async () => {
    auth.mockResolvedValue(CLE_DE_LECTURE);
    comptes.push({
      id: "ailleurs",
      tenantId: "t2",
      email: "alex@autre.example",
      name: null,
      role: "LEARNER",
      service: null,
      isActive: true,
      createdAt: new Date("2026-01-05T08:00:00Z"),
      updatedAt: new Date("2026-01-05T08:00:00Z"),
    });
    const res = await GET(
      new Request("http://test/scim/v2/Users", {
        headers: { authorization: "Bearer hxa_x" },
      }),
    );
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      totalResults: number;
      Resources: { userName: string }[];
    };
    expect(j.totalResults).toBe(1);
    expect(j.Resources.map((r) => r.userName)).toEqual([
      "camille@entreprise.example",
    ]);
  });
});
