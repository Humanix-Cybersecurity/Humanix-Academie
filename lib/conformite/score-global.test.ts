// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { calculerScoreConformite, progressionsComptees } from "./score-global";

const p = (userId: string, episodeId: string) => ({ userId, episodeId });

describe("progressionsComptees", () => {
  it("ne garde que les progressions d'un siege, sur un episode attendu", () => {
    const gardees = progressionsComptees(
      [
        p("u1", "e1"), // compte
        p("admin", "e1"), // compte qui n'est pas un siege
        p("u1", "e9"), // episode d'une saison qui n'est plus publiee
      ],
      ["u1", "u2"],
      ["e1", "e2"],
    );
    expect(gardees).toEqual([p("u1", "e1")]);
  });

  it("sans liste d'episodes, ne filtre que sur les sieges", () => {
    expect(
      progressionsComptees([p("u1", "e9"), p("admin", "e1")], ["u1"]),
    ).toEqual([p("u1", "e9")]);
  });

  it("ne compte pas deux fois la meme personne sur le meme episode", () => {
    // La base l'interdit (unicite userId + episodeId), mais ce calcul ne
    // doit pas en dependre pour rester borne.
    expect(
      progressionsComptees([p("u1", "e1"), p("u1", "e1")], ["u1"], ["e1"]),
    ).toHaveLength(1);
  });

  it("garde les autres champs de la progression", () => {
    const riche = { userId: "u1", episodeId: "e1", score: 120 };
    expect(progressionsComptees([riche], ["u1"])[0]).toBe(riche);
  });
});

describe("calculerScoreConformite", () => {
  const episodes = ["e1", "e2", "e3", "e4"];

  it("organisation sans siege : tout vaut zero, sans division par zero", () => {
    expect(
      calculerScoreConformite({ sieges: [], episodes, terminees: [] }),
    ).toEqual({
      conformityScore: 0,
      activationRate: 0,
      totalSeats: 0,
      activatedSeats: 0,
      completedEpisodes: 0,
      totalEpisodes: 0,
      verdict: "À AMÉLIORER",
    });
  });

  it("deux sieges, un episode termine par l'un : 28", () => {
    // 50 % d'activation (x 0,4) + 1 episode sur 8 (x 0,6) = 20 + 7,5.
    expect(
      calculerScoreConformite({
        sieges: ["u1", "u2"],
        episodes,
        terminees: [p("u1", "e1")],
      }),
    ).toEqual({
      conformityScore: 28,
      activationRate: 50,
      totalSeats: 2,
      activatedSeats: 1,
      completedEpisodes: 1,
      totalEpisodes: 8,
      verdict: "À AMÉLIORER",
    });
  });

  it("les episodes termines par un compte qui n'est pas un siege ne changent rien", () => {
    // Le defaut d'avant : un compte ADMIN qui termine les quatre episodes
    // faisait passer ce score de 28 a 78 et le verdict a CORRECT.
    const sansAdmin = calculerScoreConformite({
      sieges: ["u1", "u2"],
      episodes,
      terminees: [p("u1", "e1")],
    });
    const avecAdmin = calculerScoreConformite({
      sieges: ["u1", "u2"],
      episodes,
      terminees: [p("u1", "e1"), ...episodes.map((e) => p("admin", e))],
    });
    expect(avecAdmin).toEqual(sansAdmin);
  });

  it("ne depasse jamais 100, ni plus de sieges actives que de sieges", () => {
    // Un apprenant actif et un autre compte ont chacun tout termine : la
    // route rendait conformityScore 200 et 2 sieges actives pour 1.
    const r = calculerScoreConformite({
      sieges: ["u1"],
      episodes,
      terminees: ["u1", "u2"].flatMap((u) => episodes.map((e) => p(u, e))),
    });
    expect(r).toMatchObject({
      conformityScore: 100,
      activationRate: 100,
      totalSeats: 1,
      activatedSeats: 1,
      completedEpisodes: 4,
      totalEpisodes: 4,
      verdict: "EXCELLENT",
    });
  });

  it("ne compte pas un episode hors du catalogue attendu", () => {
    const r = calculerScoreConformite({
      sieges: ["u1"],
      episodes: ["e1", "e2"],
      terminees: [p("u1", "e1"), p("u1", "e2"), p("u1", "retire")],
    });
    expect(r.completedEpisodes).toBe(2);
    expect(r.conformityScore).toBe(100);
  });

  it.each([
    [80, "EXCELLENT"],
    [79, "CORRECT"],
    [50, "CORRECT"],
    [49, "À AMÉLIORER"],
  ] as const)("verdict a %i : %s", (score, verdict) => {
    // 100 sieges, un seul episode : le score vaut le nombre de sieges qui
    // l'ont termine.
    const sieges = Array.from({ length: 100 }, (_, i) => `u${i}`);
    const r = calculerScoreConformite({
      sieges,
      episodes: ["e1"],
      terminees: sieges.slice(0, score).map((u) => p(u, "e1")),
    });
    expect(r.conformityScore).toBe(score);
    expect(r.verdict).toBe(verdict);
  });
});
