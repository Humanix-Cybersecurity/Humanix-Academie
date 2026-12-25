// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Qui peut creer quelle cle d'API.
//
// Une cle de lecture se cree des le role RSSI (brancher un outil de GRC).
// Une cle qui ECRIT par SCIM cree des comptes et leur donne un role jusqu'a
// ADMIN : seul un compte ADMIN (ou SUPERADMIN) peut en creer une. La portee
// se decide ici, cote serveur : jamais d'apres un champ libre du formulaire.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => session() }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
  AuditActions: {
    API_KEY_CREATED: "API_KEY_CREATED",
    API_KEY_REVOKED: "API_KEY_REVOKED",
  },
}));

type Cle = Record<string, unknown> & { id: string };
const cles: Cle[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    apiKey: {
      create: async (a: { data: Record<string, unknown> }) => {
        const cle: Cle = {
          id: `k${cles.length + 1}`,
          isActive: true,
          ...a.data,
        };
        cles.push(cle);
        return cle;
      },
      findUnique: async (a: { where: { id: string } }) =>
        cles.find((c) => c.id === a.where.id) ?? null,
      update: async (a: {
        where: { id: string };
        data: Record<string, unknown>;
      }) =>
        Object.assign(
          cles.find((c) => c.id === a.where.id)!,
          a.data,
        ),
      delete: async (a: { where: { id: string } }) => {
        cles.splice(
          cles.findIndex((c) => c.id === a.where.id),
          1,
        );
        return {};
      },
    },
  },
}));

import { createApiKey, deleteApiKey, revokeApiKey } from "./actions";

function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) f.set(cle, valeur);
  return f;
}

function connecter(role: string | null) {
  session.mockResolvedValue(
    role
      ? { user: { id: "u1", email: "camille@entreprise.example", role } }
      : null,
  );
}

beforeEach(() => {
  cles.length = 0;
  audit.mockReset();
  session.mockReset();
});

describe("createApiKey : la portee", () => {
  it.each(["RSSI", "ADMIN", "SUPERADMIN"])(
    "%s cree une cle de lecture",
    async (role) => {
      connecter(role);
      const res = await createApiKey(formulaire({ name: "Tableau de bord" }));
      expect(res.plain).toMatch(/^hxa_/);
      expect(cles).toHaveLength(1);
      expect(cles[0]).toMatchObject({ tenantId: "t1", scopes: "read" });
    },
  );

  it.each(["ADMIN", "SUPERADMIN"])(
    "%s cree une cle qui ecrit par SCIM",
    async (role) => {
      connecter(role);
      await createApiKey(formulaire({ name: "Annuaire", scim: "on" }));
      expect(cles[0].scopes).toBe("read,scim");
    },
  );

  it("un RSSI ne cree PAS de cle qui ecrit par SCIM", async () => {
    connecter("RSSI");
    await expect(
      createApiKey(formulaire({ name: "Annuaire", scim: "on" })),
    ).rejects.toThrow("forbidden");
    expect(cles).toHaveLength(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    ["scopes", "read,scim"],
    ["scopes", "scim"],
    ["scopes", "*"],
    ["scim", "true"],
    ["scim", "1"],
  ])(
    "le champ libre %s=%s ne donne aucune portee d'ecriture",
    async (champ, valeur) => {
      connecter("ADMIN");
      await createApiKey(formulaire({ name: "Essai", [champ]: valeur }));
      expect(cles[0].scopes).toBe("read");
    },
  );

  it.each(["MANAGER", "LEARNER", null])(
    "%s ne cree aucune cle",
    async (role) => {
      connecter(role);
      await expect(createApiKey(formulaire({ name: "x" }))).rejects.toThrow();
      expect(cles).toHaveLength(0);
    },
  );

  it("ne garde jamais la cle en clair", async () => {
    connecter("ADMIN");
    const { plain } = await createApiKey(formulaire({ name: "x" }));
    expect(JSON.stringify(cles)).not.toContain(plain);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(plain);
  });
});

// Les quatre valeurs que propose la liste du formulaire
// (components/ApiKeysManager.tsx), dont 90, son choix par defaut.
describe("createApiKey : la duree de vie", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T10:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["30", "2027-01-24T10:00:00.000Z"],
    ["90", "2027-03-25T10:00:00.000Z"],
    ["365", "2027-12-25T10:00:00.000Z"],
  ])(
    "expiresInDays=%s : la cle expire le %s, et le journal le dit",
    async (jours, fin) => {
      connecter("RSSI");
      await createApiKey(formulaire({ name: "SIEM", expiresInDays: jours }));
      expect(cles[0].expiresAt).toEqual(new Date(fin));
      expect(audit.mock.calls[0][0]).toMatchObject({
        metadata: { expiresAt: fin },
      });
    },
  );

  it("expiresInDays=0 : la cle n'a pas de date de fin", async () => {
    connecter("RSSI");
    await createApiKey(formulaire({ name: "SIEM", expiresInDays: "0" }));
    expect(cles[0].expiresAt).toBeNull();
    expect(audit.mock.calls[0][0]).toMatchObject({
      metadata: { expiresAt: null },
    });
  });
});

describe("le journal d'audit des cles", () => {
  it("la creation dit qui, quelle cle et quelle portee", async () => {
    connecter("ADMIN");
    await createApiKey(formulaire({ name: "Annuaire", scim: "on" }));
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "API_KEY_CREATED",
      tenantId: "t1",
      actor: {
        userId: "u1",
        email: "camille@entreprise.example",
        role: "ADMIN",
      },
      target: { type: "api_key", id: "k1", label: "Annuaire" },
      metadata: { scopes: "read,scim" },
    });
  });

  it("la revocation et la suppression sont journalisees", async () => {
    connecter("ADMIN");
    await createApiKey(formulaire({ name: "A" }));
    await createApiKey(formulaire({ name: "B" }));
    audit.mockReset();
    await revokeApiKey("k1");
    await deleteApiKey("k2");
    expect(
      audit.mock.calls.map((c) => (c[0] as { action: string }).action),
    ).toEqual(["API_KEY_REVOKED", "API_KEY_REVOKED"]);
    expect(cles.find((c) => c.id === "k1")?.isActive).toBe(false);
    expect(cles.find((c) => c.id === "k2")).toBeUndefined();
  });

  it("on ne touche pas a la cle d'une autre organisation", async () => {
    connecter("ADMIN");
    cles.push({ id: "ailleurs", tenantId: "t2", isActive: true });
    await expect(revokeApiKey("ailleurs")).rejects.toThrow("not_found");
    await expect(deleteApiKey("ailleurs")).rejects.toThrow("not_found");
    expect(cles.find((c) => c.id === "ailleurs")?.isActive).toBe(true);
    expect(audit).not.toHaveBeenCalled();
  });
});
