// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Statistiques consolidees du siege (/admin/etablissements). La page affiche
// « sieges actives / sieges » : le numerateur ne doit compter que des sieges.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  compte,
  EPISODES,
  garde,
  terminee,
} from "@/lib/conformite/jeu-population.test-util";

const base = vi.hoisted(() => ({
  users: [] as Record<string, unknown>[],
  progress: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      // Appelee deux fois : les etablissements du siege, puis leurs fiches.
      findMany: async (a?: { where?: Record<string, unknown> }) =>
        a?.where && "parentTenantId" in a.where
          ? []
          : [{ id: "t1", name: "Siège", establishmentType: null }],
    },
    user: {
      findMany: async (a?: { where?: Record<string, unknown> }) =>
        base.users.filter((u) => garde(u, a?.where)),
    },
    progress: {
      findMany: async (a?: { where?: Record<string, unknown> }) =>
        base.progress.filter((p) => garde(p, a?.where)),
    },
  },
}));

import { buildConsolidatedStats } from "./index";

beforeEach(() => {
  const u1 = compte("u1");
  base.users = [u1, compte("u2")];
  base.progress = [terminee(u1, "e1")];
});

describe("buildConsolidatedStats", () => {
  it("deux sieges, un seul active", async () => {
    expect(await buildConsolidatedStats("t1")).toMatchObject({
      totalSeats: 2,
      activatedSeats: 1,
      completedEpisodes: 1,
      byEstablishment: [{ tenantId: "t1", seats: 2, completedEpisodes: 1 }],
    });
  });

  it("les comptes qui ne sont pas des sieges ne sont comptes nulle part", async () => {
    // Avant : la page pouvait afficher plus de sieges actives que de sieges.
    const avant = await buildConsolidatedStats("t1");
    for (const autre of [
      compte("admin", "ADMIN"),
      compte("parti", "LEARNER", false),
    ]) {
      base.users.push(autre);
      base.progress.push(...EPISODES.map((e) => terminee(autre, e)));
    }
    expect(await buildConsolidatedStats("t1")).toEqual(avant);
  });
});
