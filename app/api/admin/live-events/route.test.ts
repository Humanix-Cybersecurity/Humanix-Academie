// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le flux de /api/admin/live-events s'arrete quand plus personne ne le lit,
// et HEAD n'en cree pas.
//
// Le flux tourne sur deux minuteurs : une lecture en base toutes les trois
// secondes, un battement toutes les vingt-cinq. Ils s'arretent avec lui, et
// ne demarrent pas pour une requete qui ne lit aucun corps.

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const doublure = vi.hoisted(() => ({
  session: null as { user: { id: string; role: string } } | null,
  lectures: 0,
}));

vi.mock("@/lib/auth", () => ({ auth: async () => doublure.session }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findMany: async () => {
        doublure.lectures += 1;
        return [];
      },
    },
  },
}));

import { GET, HEAD } from "./route";

const ADRESSE = "http://test/api/admin/live-events";
const session = (role: string) => ({ user: { id: "u1", role } });

beforeEach(() => {
  vi.useFakeTimers();
  doublure.session = session("ADMIN");
  doublure.lectures = 0;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("HEAD /api/admin/live-events", () => {
  it("ne cree ni minuteur ni lecture en base", async () => {
    const res = await HEAD();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.body).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(doublure.lectures).toBe(0);
  });

  it("applique les regles d'acces de GET, sans corps", async () => {
    doublure.session = null;
    const anonyme = await HEAD();
    expect(anonyme.status).toBe(401);
    expect(anonyme.body).toBeNull();

    doublure.session = session("LEARNER");
    const apprenant = await HEAD();
    expect(apprenant.status).toBe(403);
    expect(apprenant.body).toBeNull();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("GET /api/admin/live-events", () => {
  it("garde ses refus", async () => {
    doublure.session = null;
    expect((await GET(new NextRequest(ADRESSE))).status).toBe(401);

    doublure.session = session("LEARNER");
    expect((await GET(new NextRequest(ADRESSE))).status).toBe(403);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("temoin : tant qu'il est ouvert, le flux lit la base toutes les trois secondes", async () => {
    const res = await GET(new NextRequest(ADRESSE));
    expect(res.status).toBe(200);

    await vi.advanceTimersByTimeAsync(30_000);

    // Une lecture au depart, puis une toutes les trois secondes.
    expect(doublure.lectures).toBe(11);
    expect(vi.getTimerCount()).toBe(2);
  });

  it("s'arrete quand son lecteur annule le flux", async () => {
    const res = await GET(new NextRequest(ADRESSE));
    const lecteur = res.body!.getReader();
    const premier = await lecteur.read();
    expect(new TextDecoder().decode(premier.value)).toContain("event: ready");
    expect(vi.getTimerCount()).toBe(2);

    await lecteur.cancel();

    expect(vi.getTimerCount()).toBe(0);
    const lues = doublure.lectures;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(doublure.lectures).toBe(lues);
  });

  it("s'arrete quand la requete est interrompue", async () => {
    const coupure = new AbortController();
    await GET(new NextRequest(ADRESSE, { signal: coupure.signal }));
    expect(vi.getTimerCount()).toBe(2);

    coupure.abort();

    expect(vi.getTimerCount()).toBe(0);
    const lues = doublure.lectures;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(doublure.lectures).toBe(lues);
  });
});
