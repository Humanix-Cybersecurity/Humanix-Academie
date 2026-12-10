// SPDX-License-Identifier: AGPL-3.0-or-later
// Lancer un exercice de crise est une fonction de l'offre Pro : la console
// l'etiquette « Pro+ », la route de creation le verifie.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  role: "ADMIN",
  plan: "starter" as string | null,
  create: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "u1", role: m.role, tenantId: "t1" } }),
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: { findUnique: async () => ({ plan: m.plan }) },
    crisisExercise: { findUnique: async () => null, create: m.create },
  },
}));

import { DRILL_SCENARIOS } from "@/lib/drill/scenarios";
import { FEATURE_MIN_PLAN } from "@/lib/plans";
import { POST } from "./route";

const lancer = () =>
  POST(
    new Request("http://hx.localhost/api/drill", {
      method: "POST",
      body: JSON.stringify({ scenarioId: DRILL_SCENARIOS[0].id }),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  m.role = "ADMIN";
  m.plan = "starter";
  m.create.mockResolvedValue({ id: "e1", code: "ABCDEF" });
});

describe("POST /api/drill", () => {
  it("l'exercice de crise demande l'offre Pro", () => {
    expect(FEATURE_MIN_PLAN.crisis_drill).toBe("pro");
  });

  it("un espace Starter ne lance pas d'exercice : 402, rien n'est cree", async () => {
    const res = await lancer();
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({
      error: "plan_too_low",
      feature: "crisis_drill",
    });
    expect(m.create).not.toHaveBeenCalled();
  });

  it("un espace sans offre connue est traite comme Starter", async () => {
    m.plan = null;
    expect((await lancer()).status).toBe(402);
    expect(m.create).not.toHaveBeenCalled();
  });

  it.each(["pro", "enterprise"])(
    "un espace %s lance l'exercice",
    async (plan) => {
      m.plan = plan;
      const res = await lancer();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: "e1", code: "ABCDEF" });
      expect(m.create).toHaveBeenCalledTimes(1);
    },
  );

  it("l'exploitant de la plateforme passe quelle que soit l'offre", async () => {
    m.role = "SUPERADMIN";
    expect((await lancer()).status).toBe(200);
  });

  it("un role sans droit d'administration reste refuse avant l'offre", async () => {
    m.role = "LEARNER";
    m.plan = "pro";
    expect((await lancer()).status).toBe(403);
    expect(m.create).not.toHaveBeenCalled();
  });
});

describe("la page de la console", () => {
  const page = readFileSync(
    join(process.cwd(), "app/admin/exercice-crise/page.tsx"),
    "utf8",
  );

  it("applique la meme regle que la route", () => {
    expect(page).toContain(
      'planHasFeature(plan, "crisis_drill", session?.user?.role)',
    );
    expect(page).toContain('feature="crisis_drill"');
  });

  it("garde la liste des sessions deja jouees hors du controle d'offre", () => {
    const controle = page.indexOf("{peutLancer ? (");
    const fin = page.indexOf(")}", page.indexOf("<PlanGate"));
    const liste = page.indexOf("Sessions récentes");
    expect(controle).toBeGreaterThan(0);
    expect(liste).toBeGreaterThan(fin);
  });
});
