// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Tableau de bord de l'administration : les chiffres remis a AdminDashboard
// ne comptent que les comptes d'apprenant actifs. Avant, les episodes
// termines par un compte d'administration y faisaient monter l'activation,
// jusqu'a afficher plus de sieges actives que de sieges.

import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  compte,
  EPISODES,
  garde,
  terminee,
  type Compte,
} from "@/lib/conformite/jeu-population.test-util";

// La garde de la console a ses propres tests (lib/acces-console.test.ts).
vi.mock("@/lib/acces-console", () => ({
  exigerAdministration: async () => ({}),
}));
vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "a1", role: "ADMIN", name: "Camille" } }),
}));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/components/HexBackdrop", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));

type Props = {
  stats: Record<string, number>;
  teamProgress: { episodesDone: number; totalEpisodes: number }[];
  saisonsBreakdown: { completed: number; total: number }[];
};
const rendu = vi.hoisted(() => ({ props: null as unknown }));
vi.mock("@/components/AdminDashboard", () => ({
  default: (props: unknown) => {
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

import AdminPage from "./page";

async function tableau(): Promise<Props> {
  renderToStaticMarkup(await AdminPage());
  return rendu.props as Props;
}

let u1: Compte;

beforeEach(() => {
  u1 = compte("u1");
  base.users = [u1, compte("u2")];
  base.progress = [terminee(u1, "e1")];
  rendu.props = null;
});

describe("tableau de bord /admin", () => {
  it("deux sieges, un episode termine sur quatre par l'un", async () => {
    const t = await tableau();
    expect(t.stats).toMatchObject({
      totalSeats: 2,
      activatedSeats: 1,
      activationRate: 50,
      completedEpisodes: 1,
      totalEpisodes: 4,
      totalXP: 100,
    });
  });

  it("un compte d'administration qui termine tout ne change rien a l'affichage", async () => {
    const avant = await tableau();
    const admin = compte("admin", "ADMIN");
    base.users.push(admin);
    base.progress.push(...EPISODES.map((e) => terminee(admin, e)));
    const apres = await tableau();
    expect(apres.stats).toEqual(avant.stats);
    expect(apres.teamProgress).toEqual(avant.teamProgress);
    expect(apres.saisonsBreakdown).toEqual(avant.saisonsBreakdown);
  });

  it("un compte d'apprenant desactive ne compte plus", async () => {
    const avant = await tableau();
    const parti = compte("parti", "LEARNER", false);
    base.users.push(parti);
    base.progress.push(...EPISODES.map((e) => terminee(parti, e)));
    expect((await tableau()).stats).toEqual(avant.stats);
  });

  it("jamais plus de sieges actives que de sieges", async () => {
    const rssi = compte("rssi", "RSSI");
    base.users = [u1, rssi];
    base.progress = [u1, rssi].flatMap((u) =>
      EPISODES.map((e) => terminee(u, e)),
    );
    const { stats } = await tableau();
    expect(stats.totalSeats).toBe(1);
    expect(stats.activatedSeats).toBe(1);
    expect(stats.activationRate).toBe(100);
    expect(stats.completedEpisodes).toBe(4);
  });
});
