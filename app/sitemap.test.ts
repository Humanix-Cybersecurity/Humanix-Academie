// SPDX-License-Identifier: AGPL-3.0-or-later
// Le plan du site lu a la demande, avec ce que la base contient.
//
// Releve le 17 decembre 2026 : en production, il etait fige a la construction
// de l'image, sans base. Il n'annoncait ni les articles ni les anecdotes,
// alors que son commentaire affirmait le contraire.
import { beforeEach, describe, expect, it, vi } from "vitest";
import sitemap, { dynamic } from "./sitemap";

const base = vi.hoisted(() => ({
  libraryArticle: { findMany: vi.fn() },
  weeklyAnecdote: { findMany: vi.fn() },
  expertProfile: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: base }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "academie.example" }),
}));

const MODIFIEE = new Date("2026-12-07T06:00:00Z");

/** Le plan, par chemin : l'hote depend de la construction. */
async function plan() {
  const entrees = await sitemap();
  return new Map(entrees.map((e) => [new URL(e.url).pathname, e]));
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("DEMO_MODE", "false");
  base.libraryArticle.findMany.mockResolvedValue([
    { slug: "mots-de-passe", updatedAt: MODIFIEE },
  ]);
  base.weeklyAnecdote.findMany.mockResolvedValue([
    { slug: "chu-paralyse", updatedAt: MODIFIEE },
  ]);
  base.expertProfile.findMany.mockResolvedValue([]);
});

describe("plan du site", () => {
  it("n'est pas fige a la construction, ou la base est absente", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("annonce les articles et les anecdotes de la base", async () => {
    const entrees = await plan();
    expect([...entrees.keys()]).toEqual(
      expect.arrayContaining([
        "/",
        "/tarifs",
        "/librairie/mots-de-passe",
        "/anecdotes/chu-paralyse",
      ]),
    );
  });

  it("ne donne une date que si elle est vraie", async () => {
    const entrees = await plan();
    expect(entrees.get("/anecdotes/chu-paralyse")?.lastModified).toBe(MODIFIEE);
    // Le compteur de vues change updatedAt a chaque lecture d'un article.
    expect(
      entrees.get("/librairie/mots-de-passe")?.lastModified,
    ).toBeUndefined();
    expect(entrees.get("/tarifs")?.lastModified).toBeUndefined();
  });

  it("garde ses autres pages quand la base ne repond pas", async () => {
    const alerte = vi.spyOn(console, "warn").mockImplementation(() => {});
    base.libraryArticle.findMany.mockRejectedValue(new Error("base absente"));
    const entrees = await plan();
    expect(entrees.has("/tarifs")).toBe(true);
    expect(entrees.has("/anecdotes/chu-paralyse")).toBe(true);
    expect(alerte).toHaveBeenCalledOnce();
    alerte.mockRestore();
  });

  it("sur la demo, n'annonce que la page qui lui est propre", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    expect([...(await plan()).keys()]).toEqual(["/demo"]);
  });
});
