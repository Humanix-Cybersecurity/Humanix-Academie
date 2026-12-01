// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Test de CONTRAT de la route, avec la vraie formule (lib/conformite/
// score-global.ts) et une base simulee. Ce qu'il fige : le score ne depend
// que des comptes d'apprenant actifs, et ne peut pas depasser 100.

import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
vi.mock("@/lib/api-auth", () => ({
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));

const base = vi.hoisted(() => ({
  users: [] as { id: string; role: string; isActive: boolean }[],
  episodes: [] as string[],
  terminees: [] as { userId: string; episodeId: string }[],
  where: {} as Record<string, unknown>,
}));
vi.mock("@/lib/db", () => {
  // Filtre minimal, celui dont la route depend : egalite sur les champs
  // demandes. Les clauses sont notees pour verifier le cloisonnement.
  const garde = (
    ligne: Record<string, unknown>,
    where: Record<string, unknown> = {},
  ) =>
    Object.entries(where).every(
      ([cle, v]) =>
        typeof v === "object" || !(cle in ligne) || ligne[cle] === v,
    );
  const noter = (modele: string, a?: { where?: Record<string, unknown> }) => {
    base.where[modele] = a?.where;
  };
  return {
    db: {
      user: {
        findMany: async (a?: { where?: Record<string, unknown> }) => {
          noter("user", a);
          return base.users.filter((u) => garde(u, a?.where));
        },
      },
      saison: {
        findMany: async (a?: { where?: Record<string, unknown> }) => {
          noter("saison", a);
          return [{ id: "s1", episodes: base.episodes.map((id) => ({ id })) }];
        },
      },
      progress: {
        findMany: async (a?: { where?: Record<string, unknown> }) => {
          noter("progress", a);
          return base.terminees.map((t) => ({ ...t, status: "COMPLETED" }));
        },
      },
    },
  };
});

import { GET } from "./route";

type Corps = {
  data: {
    conformityScore: number;
    activationRate: number;
    totalSeats: number;
    activatedSeats: number;
    completedEpisodes: number;
    totalEpisodes: number;
    verdict: string;
    computedAt: string;
  };
  meta: { tenantId: string };
};

async function appeler(): Promise<{ status: number; corps: Corps }> {
  const res = await GET(
    new Request("http://test/api/v1/conformity-score", {
      headers: { authorization: "Bearer hxa_x" },
    }),
  );
  return { status: res.status, corps: (await res.json()) as Corps };
}

const apprenant = (id: string) => ({ id, role: "LEARNER", isActive: true });
const p = (userId: string, episodeId: string) => ({ userId, episodeId });

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue({ ok: true, tenantId: "t1", apiKeyId: "k1" });
  base.users = [apprenant("u1"), apprenant("u2")];
  base.episodes = ["e1", "e2", "e3", "e4"];
  base.terminees = [p("u1", "e1")];
  base.where = {};
});

describe("GET /api/v1/conformity-score", () => {
  it("rend l'erreur de l'authentification telle quelle", async () => {
    auth.mockResolvedValue({ ok: false, error: "missing_token", status: 401 });
    const r = await appeler();
    expect(r.status).toBe(401);
    expect(r.corps).toEqual({ error: "missing_token" });
  });

  it("deux sieges, un episode termine sur quatre : 28, a ameliorer", async () => {
    const r = await appeler();
    expect(r.status).toBe(200);
    expect(r.corps.meta).toEqual({ tenantId: "t1" });
    expect(r.corps.data).toMatchObject({
      conformityScore: 28,
      activationRate: 50,
      totalSeats: 2,
      activatedSeats: 1,
      completedEpisodes: 1,
      totalEpisodes: 8,
      verdict: "À AMÉLIORER",
    });
    expect(r.corps.data.computedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it("un compte d'administration qui termine les modules ne change pas le score", async () => {
    // Avant : 78 et « CORRECT » au lieu de 28 et « A AMELIORER ».
    const avant = (await appeler()).corps.data;
    base.users.push({ id: "admin", role: "ADMIN", isActive: true });
    base.terminees.push(...base.episodes.map((e) => p("admin", e)));
    const apres = (await appeler()).corps.data;
    expect({ ...apres, computedAt: "" }).toEqual({ ...avant, computedAt: "" });
  });

  it("un compte d'apprenant desactive ne compte ni comme siege ni par ses episodes", async () => {
    const avant = (await appeler()).corps.data;
    base.users.push({ id: "parti", role: "LEARNER", isActive: false });
    base.terminees.push(...base.episodes.map((e) => p("parti", e)));
    const apres = (await appeler()).corps.data;
    expect({ ...apres, computedAt: "" }).toEqual({ ...avant, computedAt: "" });
  });

  it("ne depasse pas 100, ni plus de sieges actives que de sieges", async () => {
    // Avant : conformityScore 200, activationRate 200, 2 sieges actives
    // pour 1 siege, 8 episodes termines sur 4.
    base.users = [
      apprenant("u1"),
      { id: "rssi", role: "RSSI", isActive: true },
    ];
    base.terminees = ["u1", "rssi"].flatMap((u) =>
      base.episodes.map((e) => p(u, e)),
    );
    const { data } = (await appeler()).corps;
    expect(data).toMatchObject({
      conformityScore: 100,
      activationRate: 100,
      totalSeats: 1,
      activatedSeats: 1,
      completedEpisodes: 4,
      totalEpisodes: 4,
      verdict: "EXCELLENT",
    });
  });

  it("organisation sans apprenant : zero partout, pas d'erreur", async () => {
    base.users = [{ id: "admin", role: "ADMIN", isActive: true }];
    base.terminees = [p("admin", "e1")];
    const { data } = (await appeler()).corps;
    expect(data).toMatchObject({
      conformityScore: 0,
      activationRate: 0,
      totalSeats: 0,
      activatedSeats: 0,
      completedEpisodes: 0,
    });
  });

  it("ne lit que les donnees de l'organisation de la cle", async () => {
    await appeler();
    expect(base.where.user).toMatchObject({ tenantId: "t1" });
    expect(base.where.progress).toMatchObject({ tenantId: "t1" });
    expect(base.where.saison).toMatchObject({
      OR: [{ tenantId: null }, { tenantId: "t1" }],
    });
  });
});
