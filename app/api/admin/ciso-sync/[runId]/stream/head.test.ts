// SPDX-License-Identifier: AGPL-3.0-or-later
//
// HEAD /api/admin/ciso-sync/[runId]/stream : les regles d'acces de GET, sans
// demarrer la boucle qui relit le journal du run toutes les 400 ms.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const doublure = vi.hoisted(() => ({
  session: null as { user: { id: string; role: string } } | null,
  run: null as { id: string; tenantId: string; status: string } | null,
  lectures: 0,
}));

vi.mock("@/lib/auth", () => ({ auth: async () => doublure.session }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/lib/db", () => ({
  db: {
    cisoAssistantSyncRun: {
      findUnique: async () => {
        doublure.lectures += 1;
        return doublure.run;
      },
    },
  },
}));

import { HEAD } from "./route";

const appel = () =>
  HEAD(
    new Request("http://test/api/admin/ciso-sync/r1/stream", {
      method: "HEAD",
    }),
    { params: Promise.resolve({ runId: "r1" }) },
  );

beforeEach(() => {
  vi.useFakeTimers();
  doublure.session = { user: { id: "u1", role: "ADMIN" } };
  doublure.run = { id: "r1", tenantId: "t1", status: "running" };
  doublure.lectures = 0;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("HEAD /api/admin/ciso-sync/[runId]/stream", () => {
  it("repond sans corps et ne relit pas le run en boucle", async () => {
    const res = await appel();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.body).toBeNull();

    // Une seule lecture : celle qui verifie que le run appartient a l'espace.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(doublure.lectures).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("applique les regles d'acces de GET, sans corps", async () => {
    doublure.session = null;
    const anonyme = await appel();
    expect(anonyme.status).toBe(401);
    expect(anonyme.body).toBeNull();
    expect(doublure.lectures).toBe(0);

    doublure.session = { user: { id: "u1", role: "MANAGER" } };
    expect((await appel()).status).toBe(403);
    expect(doublure.lectures).toBe(0);
  });

  it("ne dit rien d'un run d'un autre espace, ni d'un run inconnu", async () => {
    doublure.run = { id: "r1", tenantId: "t2", status: "running" };
    const ailleurs = await appel();
    expect(ailleurs.status).toBe(404);
    expect(ailleurs.body).toBeNull();

    doublure.run = null;
    expect((await appel()).status).toBe(404);
  });
});
