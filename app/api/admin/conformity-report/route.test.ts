// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le rapport de conformite est un PDF remis a des tiers. Ses chiffres ne
// doivent compter que les comptes d'apprenant actifs : avant, un compte
// d'administration qui parcourait les modules y faisait monter le score.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  compte,
  EPISODES,
  garde,
  terminee,
  type Compte,
} from "@/lib/conformite/jeu-population.test-util";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => session(...a) }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@react-pdf/renderer", () => ({
  renderToBuffer: async () => Buffer.from("%PDF-essai"),
}));

type Rapport = {
  stats: Record<string, number>;
  team: { name: string; episodesDone: number; totalEpisodes: number }[];
  saisonsBreakdown: { completed: number; total: number; pct: number }[];
};
const rendu = vi.hoisted(() => ({ props: null as unknown }));
vi.mock("@/lib/pdf-report", () => ({
  ConformityReport: (props: unknown) => {
    rendu.props = props;
    return null;
  },
}));

const base = vi.hoisted(() => ({
  users: [] as Record<string, unknown>[],
  progress: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      findUnique: async () => ({ id: "t1", name: "Essai", slug: "essai" }),
    },
    user: {
      findMany: async (a?: { where?: Record<string, unknown> }) =>
        base.users.filter((u) => garde(u, a?.where)),
    },
    saison: {
      findMany: async () => [
        { id: "s1", title: "Saison", episodes: EPISODES.map((id) => ({ id })) },
      ],
    },
    progress: {
      findMany: async (a?: { where?: Record<string, unknown> }) =>
        base.progress.filter((p) => garde(p, a?.where)),
    },
  },
}));

import { GET } from "./route";

async function rapport(): Promise<Rapport> {
  const res = await GET();
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/pdf");
  return rendu.props as Rapport;
}

let u1: Compte;
let u2: Compte;

beforeEach(() => {
  session.mockReset();
  session.mockResolvedValue({
    user: { id: "a1", role: "ADMIN", name: "Admin", email: "a@essai.example" },
  });
  u1 = compte("u1");
  u2 = compte("u2");
  base.users = [u1, u2];
  base.progress = [terminee(u1, "e1")];
  rendu.props = null;
});

describe("GET /api/admin/conformity-report", () => {
  it("401 sans session, 403 pour un compte d'apprenant", async () => {
    session.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    session.mockResolvedValue({ user: { id: "u1", role: "LEARNER" } });
    expect((await GET()).status).toBe(403);
  });

  it("deux sieges, un episode termine sur quatre par l'un", async () => {
    const r = await rapport();
    expect(r.stats).toMatchObject({
      totalSeats: 2,
      activatedSeats: 1,
      activationRate: 50,
      completedEpisodes: 1,
      totalEpisodes: 4,
      conformityScore: 28,
    });
    expect(r.team.map((t) => t.episodesDone)).toEqual([1, 0]);
  });

  it("un compte d'administration qui termine tout ne change aucun chiffre du rapport", async () => {
    // Avant : score 28 -> 78, 2 sieges actives sur 2, et « 5 episodes
    // termines » pour un catalogue de 4.
    const avant = await rapport();
    const admin = compte("admin", "ADMIN");
    base.users.push(admin);
    base.progress.push(...EPISODES.map((e) => terminee(admin, e)));
    const apres = await rapport();
    expect(apres.stats).toEqual(avant.stats);
    expect(apres.saisonsBreakdown).toEqual(avant.saisonsBreakdown);
    expect(apres.team).toEqual(avant.team);
  });

  it("un episode hors des saisons publiees ne compte pas dans le decompte d'une personne", async () => {
    // Une saison depubliee laisse ses progressions en base. Sans le tri, la
    // ligne de la personne affichait « 2 episodes sur 4 » en en comptant un
    // qui n'est plus au programme, et jusqu'a plus d'episodes qu'il n'y en a.
    const avant = await rapport();
    base.progress.push(terminee(u1, "episode-depublie"));
    const apres = await rapport();
    expect(apres.team).toEqual(avant.team);
    expect(apres.stats).toEqual(avant.stats);
    for (const ligne of apres.team)
      expect(ligne.episodesDone).toBeLessThanOrEqual(ligne.totalEpisodes);
  });

  it("un compte d'apprenant desactive ne compte plus", async () => {
    const avant = await rapport();
    const parti = compte("parti", "LEARNER", false);
    base.users.push(parti);
    base.progress.push(...EPISODES.map((e) => terminee(parti, e)));
    expect((await rapport()).stats).toEqual(avant.stats);
  });

  it("le score ne depasse pas 100 et les sieges actives ne depassent pas les sieges", async () => {
    const rssi = compte("rssi", "RSSI");
    base.users = [u1, rssi];
    base.progress = [u1, rssi].flatMap((u) =>
      EPISODES.map((e) => terminee(u, e)),
    );
    const { stats } = await rapport();
    expect(stats).toMatchObject({
      totalSeats: 1,
      activatedSeats: 1,
      activationRate: 100,
      completedEpisodes: 4,
      conformityScore: 100,
    });
  });
});
