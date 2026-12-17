// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La completion d'une saison, par les personnes a qui elle est prescrite.
// C'est l'indicateur de la formation de l'article 17 de la loi Sapin II : il
// ne doit bouger ni avec le reste du catalogue, ni avec les autres personnes.

import { beforeEach, describe, expect, it, vi } from "vitest";

type Args = { where: Record<string, unknown>; select: unknown };
const base = vi.hoisted(() => ({
  saisons: [] as Record<string, unknown>[],
  comptes: [] as Record<string, unknown>[],
  terminees: [] as Record<string, unknown>[],
  appels: {} as Record<string, unknown>,
  champs: {} as Record<string, unknown>,
}));
vi.mock("@/lib/db", () => {
  const modele = (nom: "saisons" | "comptes" | "terminees") => ({
    findMany: async (a: Args) => {
      base.appels[nom] = a.where;
      base.champs[nom] = a.select;
      return base[nom];
    },
  });
  return {
    db: {
      saison: modele("saisons"),
      user: modele("comptes"),
      progress: modele("terminees"),
    },
  };
});

import { calculerSuiviSaison, chargerSuiviSaisons } from "./saison-prescrite";

const SAISON = ["c1", "c2", "c3", "c4"];
const personne = (id: string, ...groupes: string[]) => ({ id, groupes });
const fait = (userId: string, ...episodes: string[]) =>
  episodes.map((episodeId) => ({ userId, episodeId }));

const suivi = (
  surcharge: Partial<Parameters<typeof calculerSuiviSaison>[0]> = {},
) =>
  calculerSuiviSaison({
    titre: "Anti-corruption",
    episodes: SAISON,
    desactivee: false,
    groupes: ["achats", "direction"],
    personnes: [
      personne("acheteur", "achats"),
      personne("cadre", "direction", "achats"),
      personne("atelier", "atelier"),
      personne("sans-groupe"),
    ],
    terminees: [],
    ...surcharge,
  });

describe("calculerSuiviSaison", () => {
  it("prescrite a des groupes : seuls leurs membres comptent, une fois chacun", () => {
    expect(
      suivi({ terminees: [...fait("acheteur", ...SAISON), ...fait("cadre")] }),
    ).toEqual({
      title: "Anti-corruption",
      active: true,
      targeted: true,
      people: 2,
      episodes: 4,
      completedEpisodes: 4,
      completionRate: 0.5,
    });
  });

  it("prescrite a aucun groupe : toute l'organisation", () => {
    expect(
      suivi({ groupes: [], terminees: fait("atelier", ...SAISON) }),
    ).toMatchObject({ targeted: false, people: 4, completionRate: 0.25 });
  });

  it("les autres personnes et les autres saisons n'y changent rien", () => {
    const avant = suivi({ terminees: fait("cadre", "c1") });
    expect(
      suivi({
        terminees: [
          ...fait("cadre", "c1", "c1", "hameconnage-1", "hameconnage-2"),
          ...fait("atelier", ...SAISON),
          ...fait("sans-groupe", ...SAISON),
          ...fait("compte-d-administration", ...SAISON),
        ],
      }),
    ).toEqual(avant);
    expect(avant.completionRate).toBe(1 / 8);
  });

  it("zero n'est pas « inconnu » : des personnes a former, rien de termine", () => {
    expect(suivi().completionRate).toBe(0);
  });

  it("rien a mesurer : pas de taux", () => {
    const tout = fait("acheteur", ...SAISON);
    for (const cas of [
      { desactivee: true, terminees: tout },
      { groupes: ["groupe-vide"], terminees: tout },
      { personnes: [], terminees: tout },
      { episodes: [], terminees: tout },
    ])
      expect(suivi(cas).completionRate, JSON.stringify(cas)).toBeNull();
    expect(suivi({ desactivee: true }).active).toBe(false);
  });
});

describe("chargerSuiviSaisons", () => {
  const saison = (reglages: Record<string, unknown> = {}) => ({
    slug: "sapin2-conformite",
    title: "Anti-corruption (Sapin II)",
    episodes: SAISON.map((id) => ({ id })),
    tenantConfigs: [],
    tenantGroupes: [{ groupId: "achats" }],
    ...reglages,
  });
  beforeEach(() => {
    base.saisons = [saison()];
    base.comptes = [
      { id: "acheteur", groups: [{ groupId: "achats" }] },
      { id: "atelier", groups: [] },
    ];
    base.terminees = fait("acheteur", "c1", "c2");
    base.appels = {};
  });
  const charger = () => chargerSuiviSaisons("t1", ["sapin2-conformite"]);

  it("rend le suivi par slug", async () => {
    expect(await charger()).toEqual({
      "sapin2-conformite": {
        title: "Anti-corruption (Sapin II)",
        active: true,
        targeted: true,
        people: 1,
        episodes: 4,
        completedEpisodes: 2,
        completionRate: 0.5,
      },
    });
  });

  it("sans reglage la saison est active, desactivee elle n'a pas de taux", async () => {
    base.saisons = [saison({ tenantConfigs: [{ isActive: true }] })];
    expect((await charger())["sapin2-conformite"].active).toBe(true);
    base.saisons = [saison({ tenantConfigs: [{ isActive: false }] })];
    expect((await charger())["sapin2-conformite"]).toMatchObject({
      active: false,
      completionRate: null,
    });
  });

  it("saison absente du catalogue : pas d'entree", async () => {
    base.saisons = [];
    expect(await charger()).toEqual({});
  });

  it("ne lit que l'organisation, les comptes actifs et les cadres compris", async () => {
    await charger();
    expect(base.appels.comptes).toEqual({
      tenantId: "t1",
      isActive: true,
      role: { in: ["LEARNER", "MANAGER"] },
    });
    expect(base.appels.terminees).toMatchObject({
      tenantId: "t1",
      status: "COMPLETED",
    });
    expect(base.appels.saisons).toMatchObject({
      isPublished: true,
      OR: [{ tenantId: null }, { tenantId: "t1" }],
    });
    // Une saison du catalogue est commune : ses réglages, eux, ne le sont pas.
    expect(base.champs.saisons).toMatchObject({
      episodes: { where: { isPublished: true } },
      tenantConfigs: { where: { tenantId: "t1" } },
      tenantGroupes: { where: { tenantId: "t1" } },
    });
  });

  it("aucune saison demandee : aucune requete", async () => {
    expect(await chargerSuiviSaisons("t1", [])).toEqual({});
    expect(base.appels).toEqual({});
  });
});
