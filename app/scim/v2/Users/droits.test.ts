// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La chaine entiere, sans doublure d'authentification : la VRAIE action de
// creation de cle, la VRAIE authentification par cle, les VRAIES routes SCIM.
// Seule la base est simulee.
//
// Ce que ce test garde : la portee d'une cle se decide a sa creation, selon
// le role de la personne qui la cree, et les routes SCIM la respectent.

import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => session() }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: async () => undefined,
}));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));
vi.mock("@/lib/password-reset", () => ({ hashIp: (ip: string) => ip }));
vi.mock("@/lib/metrics/registry", () => ({
  recordAuditMetric: () => undefined,
}));

type Ligne = Record<string, unknown>;
const cles: Ligne[] = [];
const comptes = new Map<string, Ligne>();
const journalAudit: Ligne[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    apiKey: {
      create: async (a: { data: Ligne }) => {
        const cle = { id: `k${cles.length + 1}`, isActive: true, ...a.data };
        cles.push(cle);
        return cle;
      },
      findUnique: async (a: { where: { hashedKey: string } }) => {
        const k = cles.find((c) => c.hashedKey === a.where.hashedKey);
        return k ? { ...k, tenant: { id: "t1", plan: "pro" } } : null;
      },
      update: async () => ({}),
    },
    user: {
      findUnique: async (a: { where: { email?: string } }) =>
        [...comptes.values()].find((c) => c.email === a.where.email) ?? null,
      findFirst: async (a: { where: { id: string; tenantId: string } }) => {
        const c = comptes.get(a.where.id);
        return c && c.tenantId === a.where.tenantId ? { ...c } : null;
      },
      create: async (a: { data: Ligne }) => {
        const c = {
          id: `u${comptes.size + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...a.data,
        };
        comptes.set(c.id, c);
        return c;
      },
      update: async (a: { where: { id: string }; data: Ligne }) => {
        const c = comptes.get(a.where.id)!;
        Object.assign(c, a.data, { updatedAt: new Date() });
        return { ...c };
      },
      findUniqueOrThrow: async (a: { where: { id: string } }) => {
        const c = comptes.get(a.where.id);
        if (!c) throw new Error("compte introuvable");
        return { ...c };
      },
      delete: async (a: { where: { id: string } }) => {
        comptes.delete(a.where.id);
        return {};
      },
    },
    // La suppression d'un compte le retire d'abord des listes de
    // destinataires, dans une ecriture groupee que la maquette joue sur
    // elle-meme (lib/suppression-compte.ts).
    phishingRecipientListEntry: { deleteMany: async () => ({ count: 0 }) },
    $transaction<T>(travail: (tx: unknown) => Promise<T>): Promise<T> {
      return travail(this);
    },
    event: { create: () => Promise.resolve({}) },
    auditLog: {
      create: async (a: { data: Ligne }) => {
        journalAudit.push(a.data);
        return {};
      },
    },
  },
}));

import { createApiKey } from "@/app/admin/api-keys/actions";
import { POST } from "./route";
import { DELETE, PATCH, PUT } from "./[id]/route";

const EXT = "urn:humanix:scim:schemas:extension:User:1.0";
const base = { createdAt: new Date(), updatedAt: new Date() };
const contexte = (id: string) => ({ params: Promise.resolve({ id }) });

function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) f.set(cle, valeur);
  return f;
}

function appels(cle: string) {
  const entetes = {
    authorization: `Bearer ${cle}`,
    "content-type": "application/scim+json",
  };
  const requete = (methode: string, chemin: string, corps?: unknown) =>
    new Request(`http://test/scim/v2/Users${chemin}`, {
      method: methode,
      headers: entetes,
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
  return {
    promouvoir: (id: string, email: string) =>
      PUT(
        requete("PUT", `/${id}`, { userName: email, [EXT]: { role: "ADMIN" } }),
        contexte(id),
      ),
    promouvoirParPatch: (id: string) =>
      PATCH(
        requete("PATCH", `/${id}`, {
          schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
          Operations: [{ op: "replace", path: `${EXT}:role`, value: "ADMIN" }],
        }),
        contexte(id),
      ),
    creerAdmin: (email: string) =>
      POST(requete("POST", "", { userName: email, [EXT]: { role: "ADMIN" } })),
    supprimer: (id: string) =>
      DELETE(requete("DELETE", `/${id}?hard=true`), contexte(id)),
  };
}

beforeEach(() => {
  cles.length = 0;
  comptes.clear();
  journalAudit.length = 0;
  for (const [id, role] of [
    ["rssi", "RSSI"],
    ["admin", "ADMIN"],
    ["apprenant", "LEARNER"],
  ]) {
    comptes.set(id, {
      ...base,
      id,
      tenantId: "t1",
      email: `${id}@entreprise.example`,
      name: id,
      role,
      service: null,
      isActive: true,
    });
  }
});

describe("une cle creee par un RSSI", () => {
  it("lit, et n'ecrit rien par SCIM", async () => {
    session.mockResolvedValue({
      user: { id: "rssi", email: "rssi@entreprise.example", role: "RSSI" },
    });
    // Le formulaire a beau demander l'ecriture : refuse.
    await expect(
      createApiKey(formulaire({ name: "essai", scim: "on" })),
    ).rejects.toThrow("forbidden");
    // Et le champ libre "scopes" ne donne rien.
    const { plain } = await createApiKey(
      formulaire({ name: "essai", scopes: "read,scim" }),
    );
    expect(cles).toHaveLength(1);
    expect(cles[0].scopes).toBe("read");

    const scim = appels(plain);
    const reponses = [
      await scim.promouvoir("rssi", "rssi@entreprise.example"),
      await scim.promouvoirParPatch("rssi"),
      await scim.creerAdmin("nouveau@entreprise.example"),
      await scim.supprimer("admin"),
    ];
    expect(reponses.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect(comptes.get("rssi")?.role).toBe("RSSI");
    expect(comptes.has("admin")).toBe(true);
    expect(comptes.size).toBe(3);
  });
});

describe("une cle creee par un ADMIN, avec l'ecriture SCIM", () => {
  it("provisionne, et chaque ecriture sensible est au journal d'audit", async () => {
    session.mockResolvedValue({
      user: { id: "admin", email: "admin@entreprise.example", role: "ADMIN" },
    });
    const { plain } = await createApiKey(
      formulaire({ name: "Annuaire", scim: "on" }),
    );
    expect(cles[0].scopes).toBe("read,scim");

    const scim = appels(plain);
    expect((await scim.creerAdmin("nouveau@entreprise.example")).status).toBe(
      201,
    );
    expect((await scim.promouvoirParPatch("apprenant")).status).toBe(200);
    expect((await scim.supprimer("rssi")).status).toBe(204);

    expect(journalAudit.map((l) => l.action)).toEqual([
      "API_KEY_CREATED",
      "USER_CREATED",
      "USER_ROLE_CHANGED",
      "USER_DELETED",
    ]);
    // Aucune cle en clair dans le journal.
    expect(JSON.stringify(journalAudit)).not.toContain(plain);
  });
});
