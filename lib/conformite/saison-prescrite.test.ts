// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La completion d'une saison, ou de quelques-uns de ses modules, par le public
// que vise un controle : les personnes a qui elle est prescrite, ou toute
// l'organisation. Elle ne doit bouger ni avec le reste du catalogue, ni avec
// des personnes hors de ce public.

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

import {
  calculerSuiviSaison,
  chargerSuiviSaisons,
  mesurerSaison,
} from "./saison-prescrite";

const SAISON = ["c1", "c2", "c3", "c4"];
const episodes = SAISON.map((id) => ({ id, slug: `module-${id}` }));
const personne = (id: string, ...groupes: string[]) => ({ id, groupes });
const fait = (userId: string, ...episodes: string[]) =>
  episodes.map((episodeId) => ({ userId, episodeId }));

const suivi = (
  surcharge: Partial<Parameters<typeof calculerSuiviSaison>[0]> = {},
) =>
  calculerSuiviSaison({
    titre: "Anti-corruption",
    episodes,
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
  it("prescrite a des groupes : leurs membres d'un cote, tout le monde de l'autre", () => {
    expect(
      suivi({
        terminees: [...fait("acheteur", ...SAISON), ...fait("atelier", "c1")],
      }),
    ).toEqual({
      title: "Anti-corruption",
      active: true,
      targeted: true,
      people: 2,
      episodes: 4,
      completedEpisodes: 4,
      completionRate: 0.5,
      everyone: 4,
      modules: {
        "module-c1": { prescribed: 1, everyone: 2 },
        "module-c2": { prescribed: 1, everyone: 1 },
        "module-c3": { prescribed: 1, everyone: 1 },
        "module-c4": { prescribed: 1, everyone: 1 },
      },
    });
  });

  it("prescrite a aucun groupe : toute l'organisation", () => {
    expect(
      suivi({ groupes: [], terminees: fait("atelier", ...SAISON) }),
    ).toMatchObject({ targeted: false, people: 4, completionRate: 0.25 });
  });
});

describe("mesurerSaison", () => {
  type Public = "saison_prescrite" | "saison_tous";
  const mesurer = (
    source: Public,
    surcharge: Parameters<typeof suivi>[0] = {},
    modules?: string,
  ) =>
    mesurerSaison(
      {
        type: "metric",
        source,
        label: "",
        filter: { saison: "s", ...(modules && { modules }) },
      },
      suivi(surcharge),
    );
  const lesDeuxPrescrits = {
    terminees: [...fait("acheteur", ...SAISON), ...fait("cadre", ...SAISON)],
  };

  it("public precis : seules comptent les personnes a qui la saison est prescrite", () => {
    expect(mesurer("saison_prescrite", lesDeuxPrescrits)).toEqual({
      people: 2,
      modules: 4,
      completed: 8,
      rate: 1,
    });
  });

  it("tous les utilisateurs : la prescrire a deux personnes ne la fait pas passer pour suivie", () => {
    expect(mesurer("saison_tous", lesDeuxPrescrits)).toEqual({
      people: 4,
      modules: 4,
      completed: 8,
      rate: 0.5,
    });
  });

  it("hors du public, hors de la saison ou en double : rien ne change", () => {
    const enPlus = [
      ...fait("cadre", "c1", "hameconnage-1", "hameconnage-2"),
      ...fait("compte-d-administration", ...SAISON),
    ];
    for (const source of ["saison_prescrite", "saison_tous"] as const)
      expect(
        mesurer(source, { terminees: [...fait("cadre", "c1"), ...enPlus] }),
        source,
      ).toEqual(mesurer(source, { terminees: fait("cadre", "c1") }));
    expect(
      mesurer("saison_prescrite", {
        terminees: [...fait("atelier", ...SAISON), ...enPlus],
      }).rate,
    ).toBe(1 / 8);
  });

  it("modules nommes : eux seuls comptent", () => {
    const terminees = [
      ...fait("cadre", "c2", "c4"),
      ...fait("acheteur", "c1"),
      ...fait("atelier", "c1", "c3"),
    ];
    const nommes = "module-c1,module-c3";
    expect(mesurer("saison_prescrite", { terminees }, nommes)).toEqual({
      people: 2,
      modules: 2,
      completed: 1,
      rate: 0.25,
    });
    expect(mesurer("saison_tous", { terminees }, nommes)).toMatchObject({
      completed: 3,
      rate: 3 / 8,
    });
  });

  it("un module nomme qui manque : inconnu, pas juge sur les autres", () => {
    expect(
      mesurer("saison_tous", lesDeuxPrescrits, "module-c1,module-retire"),
    ).toMatchObject({ modules: 0, completed: 0, rate: null });
  });

  it("zero n'est pas « inconnu » : des personnes a former, rien de termine", () => {
    for (const source of ["saison_prescrite", "saison_tous"] as const)
      expect(mesurer(source).rate, source).toBe(0);
  });

  it("rien a mesurer : pas de taux", () => {
    const tout = fait("acheteur", ...SAISON);
    for (const cas of [
      { desactivee: true, terminees: tout },
      { personnes: [], terminees: tout },
      { episodes: [], terminees: tout },
    ]) {
      expect(suivi(cas).completionRate, JSON.stringify(cas)).toBeNull();
      for (const source of ["saison_prescrite", "saison_tous"] as const)
        expect(mesurer(source, cas).rate, JSON.stringify(cas)).toBeNull();
    }
    expect(suivi({ desactivee: true }).active).toBe(false);
    // Prescrite a un groupe vide : personne dans le public precis, mais la
    // mesure qui vise tout le monde garde son chiffre.
    const vide = { groupes: ["groupe-vide"], terminees: tout };
    expect(suivi(vide).completionRate).toBeNull();
    expect(mesurer("saison_prescrite", vide).rate).toBeNull();
    expect(mesurer("saison_tous", vide).rate).toBe(0.25);
  });
});

describe("chargerSuiviSaisons", () => {
  const saison = (reglages: Record<string, unknown> = {}) => ({
    slug: "sapin2-conformite",
    title: "Anti-corruption (Sapin II)",
    episodes,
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
    expect(await charger()).toMatchObject({
      "sapin2-conformite": {
        title: "Anti-corruption (Sapin II)",
        active: true,
        targeted: true,
        people: 1,
        episodes: 4,
        completedEpisodes: 2,
        completionRate: 0.5,
        everyone: 2,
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
