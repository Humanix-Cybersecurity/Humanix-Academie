// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les metriques GRC alimentent l'export de preuves : le statut d'un controle
// (conforme, partiel, non conforme) en decoule. Elles ne doivent jamais
// surcoter. Deux facons de le faire sont figees ici :
//   - compter les progressions de comptes qui ne sont pas des sieges
//     (administration, RSSI, encadrement, comptes desactives) ;
//   - compter comme « active » un compte auquel un episode a seulement ete
//     assigne (Progress NOT_STARTED, cree a l'arrivee pour les parcours
//     obligatoires) et qui n'a rien termine.

import { beforeEach, describe, expect, it, vi } from "vitest";

type Ligne = Record<string, unknown>;
const base = vi.hoisted(() => ({
  users: [] as Ligne[],
  progress: [] as Ligne[],
  where: {} as Record<string, unknown>,
}));

vi.mock("@/lib/db", () => {
  const egal = (ligne: Ligne, where: Ligne = {}): boolean =>
    Object.entries(where).every(([cle, v]) => {
      if (cle === "OR") return (v as Ligne[]).some((w) => egal(ligne, w));
      if (!(cle in ligne)) return true;
      if (v === null || typeof v !== "object") return ligne[cle] === v;
      const c = v as { in?: unknown[]; not?: unknown; some?: Ligne };
      if (c.some) return (ligne[cle] as Ligne[]).some((l) => egal(l, c.some));
      if ("not" in c) return ligne[cle] !== c.not;
      return !c.in || c.in.includes(ligne[cle]);
    });
  const catalogue = {
    episodes: ["e1", "e2", "e3", "e4"].map((id) => ({ id })),
  };
  const saison = (slug: string, modules: string[], ...groupes: string[]) => ({
    slug,
    title: slug,
    episodes: modules.map((m) => ({ id: `${slug}/${m}`, slug: m })),
    tenantConfigs: [],
    tenantGroupes: groupes.map((groupId) => ({ groupId })),
  });
  // Les saisons qu'une mesure juge a part : la premiere sur les personnes a
  // qui elle est prescrite, la seconde sur tout le monde.
  const aPart = [
    saison("sapin2-conformite", ["c1", "c2"], "direction"),
    saison("teletravail", ["01-wifi-gare", "02-laptop-train", "04-vpn"]),
  ];
  return {
    db: {
      user: {
        findMany: async (a?: { where?: Ligne }) => {
          if (a?.where?.role === "LEARNER") base.where.user = a.where;
          return base.users.filter((u) => egal(u, a?.where));
        },
        count: async (a?: { where?: Ligne }) =>
          base.users.filter((u) => egal(u, a?.where)).length,
      },
      saison: {
        findMany: async (a?: { where?: Ligne }) => {
          if (a?.where && "sourceModuleId" in a.where) return [];
          if (!a?.where || !("slug" in a.where)) return [catalogue];
          return aPart.filter((s) => egal(s, { slug: a.where!.slug }));
        },
      },
      progress: {
        findMany: async (a?: { where?: Ligne }) => {
          if (!a?.where?.saison) base.where.progress = a?.where;
          return base.progress.filter((p) => egal(p, a?.where));
        },
      },
      event: { count: async () => 0 },
      marketplaceModule: { findMany: async () => [] },
    },
  };
});

import { computeGrcMetrics, resolveMetricValue } from "./grc-metrics";
import { FRAMEWORKS } from "./mapping-grc";

const compte = (
  id: string,
  role = "LEARNER",
  isActive = true,
  ...groupes: string[]
) => ({
  id,
  tenantId: "t1",
  role,
  isActive,
  groups: groupes.map((groupId) => ({ groupId })),
  mfaEnabled: false,
  passwordHash: null as string | null,
  webauthnCredentials: [] as { userVerified: boolean }[],
});
const prog = (
  userId: string,
  episodeId: string,
  status = "COMPLETED",
  quizScorePct = 80,
) => ({ tenantId: "t1", userId, episodeId, status, quizScorePct });
const TOUS = ["e1", "e2", "e3", "e4"];

beforeEach(() => {
  base.users = [compte("u1"), compte("u2")];
  base.progress = [prog("u1", "e1")];
  base.where = {};
});

describe("computeGrcMetrics", () => {
  it("deux sieges, un episode termine sur quatre par l'un", async () => {
    const m = await computeGrcMetrics("t1");
    expect(m).toMatchObject({
      totalUsers: 2,
      activeUsers: 1,
      totalEpisodes: 4,
      completedEpisodes: 1,
      certificatesCount: 0,
    });
    expect(m.completionRate).toBeCloseTo(1 / 8);
    // 0,4 x 0,5 d'activation + 0,4 x 0,125 de completion + 0,2 x 0,8 de quiz
    expect(m.tenantScore).toBeCloseTo(0.2 + 0.05 + 0.16);
  });

  it("un compte d'administration qui termine tout ne change aucune metrique", async () => {
    // Avant : tenantScore 0,41 -> 0,84, completionRate 0,125 -> 0,625, un
    // certificat compte, et le controle NIS2 sur la formation passait de
    // « partiel » a « conforme » dans l'export de preuves.
    // L'authentification forte, elle, se compte sur tous les comptes actifs.
    const { strongAuth: _, ...avant } = await computeGrcMetrics("t1");
    base.users.push(compte("admin", "ADMIN"));
    base.progress.push(...TOUS.map((e) => prog("admin", e, "COMPLETED", 100)));
    expect(await computeGrcMetrics("t1")).toMatchObject(avant);
  });

  it("un compte d'apprenant desactive ne compte plus", async () => {
    const avant = await computeGrcMetrics("t1");
    base.users.push(compte("parti", "LEARNER", false));
    base.progress.push(...TOUS.map((e) => prog("parti", e, "COMPLETED", 100)));
    expect(await computeGrcMetrics("t1")).toEqual(avant);
  });

  it("un episode seulement assigne n'active personne", async () => {
    // A l'arrivee, les parcours obligatoires creent une progression
    // NOT_STARTED. Avant : tout le monde etait « actif » sans avoir rien
    // fait, et le score partait de 0,4.
    base.progress = [
      prog("u1", "e1", "NOT_STARTED", 0),
      prog("u2", "e1", "NOT_STARTED", 0),
    ];
    const m = await computeGrcMetrics("t1");
    expect(m.activeUsers).toBe(0);
    expect(m.completedEpisodes).toBe(0);
    expect(m.tenantScore).toBe(0);
  });

  it("aucun taux ne depasse 1, meme si tout le monde a tout termine", async () => {
    base.users = [compte("u1"), compte("rssi", "RSSI")];
    base.progress = ["u1", "rssi"].flatMap((u) =>
      TOUS.map((e) => prog(u, e, "COMPLETED", 100)),
    );
    const m = await computeGrcMetrics("t1");
    expect(m.totalUsers).toBe(1);
    expect(m.activeUsers).toBe(1);
    expect(m.completedEpisodes).toBe(4);
    expect(m.completionRate).toBe(1);
    expect(m.tenantScore).toBe(1);
    expect(m.certificatesCount).toBe(1);
  });

  it("organisation sans siege : zero partout", async () => {
    base.users = [compte("admin", "ADMIN")];
    base.progress = TOUS.map((e) => prog("admin", e));
    const m = await computeGrcMetrics("t1");
    expect(m).toMatchObject({
      totalUsers: 0,
      activeUsers: 0,
      completedEpisodes: 0,
      completionRate: 0,
      tenantScore: 0,
      certificatesCount: 0,
    });
  });

  it("la saison Anti-corruption se juge a part, sur ses propres personnes", async () => {
    // Avant : la formation de l'article 17 de Sapin II etait jugee sur la
    // completion du catalogue entier, par les seuls comptes d'apprenant.
    base.users.push(compte("cadre", "MANAGER", true, "direction"));
    const lire = async () => {
      const m = await computeGrcMetrics("t1");
      return m.prescribedSeasons["sapin2-conformite"];
    };
    expect(await lire()).toMatchObject({ people: 1, completionRate: 0 });
    base.progress.push(...TOUS.map((e) => prog("cadre", e)));
    base.progress.push(
      prog("u1", "sapin2-conformite/c1"),
      prog("u1", "sapin2-conformite/c2"),
    );
    expect((await lire()).completionRate).toBe(0);
    base.progress.push(prog("cadre", "sapin2-conformite/c1"));
    expect((await lire()).completionRate).toBe(0.5);
  });

  it("une mesure du nomadisme se juge sur ses deux modules, par tout le monde", async () => {
    // ANSSI M32 : le Wi-Fi public et le VPN. Ni le reste du catalogue, ni les
    // autres modules de la meme saison ne doivent la faire monter.
    const m32 = FRAMEWORKS["ANSSI-HG"].controls.find((c) => c.ref === "M32")!;
    const lire = async () =>
      resolveMetricValue(m32.artifacts[0], await computeGrcMetrics("t1"));
    base.progress = [
      ...TOUS.flatMap((e) => [prog("u1", e), prog("u2", e)]),
      prog("u1", "teletravail/02-laptop-train"),
    ];
    expect(await lire()).toBe(0);
    base.progress.push(
      prog("u1", "teletravail/01-wifi-gare"),
      prog("u1", "teletravail/04-vpn"),
      prog("u2", "teletravail/04-vpn"),
    );
    expect(await lire()).toBe(0.75);
  });

  it("l'authentification forte : deux facteurs, sur tous les comptes actifs", async () => {
    // Avant : ANSSI M16 annoncait un « taux d'utilisateurs MFA actif » et
    // affichait le score de maturite.
    const totp = { mfaEnabled: true, passwordHash: "hash" };
    const cle = (userVerified: boolean) => ({
      webauthnCredentials: [{ userVerified }],
    });
    base.users = [
      { ...compte("rssi", "RSSI"), ...totp },
      { ...compte("admin", "ADMIN"), ...cle(true) },
      // Ceux-la ne comptent pas comme forts : rien, un mot de passe seul, un
      // code sans mot de passe (le lien recu par e-mail et le code sont deux
      // choses que l'on possede), une cle qui ne verifie pas la personne.
      compte("u1"),
      { ...compte("u2"), passwordHash: "hash" },
      { ...compte("u3"), mfaEnabled: true },
      { ...compte("u4"), ...cle(false) },
      // Et ceux-la ne comptent pas du tout.
      { ...compte("parti", "LEARNER", false), ...totp },
      { ...compte("ailleurs"), ...totp, tenantId: "t2" },
    ];
    const m = await computeGrcMetrics("t1");
    expect(m.strongAuth).toEqual({
      activeAccounts: 6,
      strongAccounts: 2,
      rate: 2 / 6,
    });
    const m16 = FRAMEWORKS["ANSSI-HG"].controls.find((c) => c.ref === "M16")!;
    expect(resolveMetricValue(m16.artifacts[0], m)).toBe(2 / 6);
  });

  it("sans compte actif, le taux d'authentification forte est inconnu, pas nul", async () => {
    base.users = [compte("parti", "LEARNER", false)];
    expect((await computeGrcMetrics("t1")).strongAuth.rate).toBeNull();
  });

  it("ne lit que l'organisation demandee", async () => {
    await computeGrcMetrics("t1");
    expect(base.where.user).toMatchObject({ tenantId: "t1" });
    expect(base.where.progress).toMatchObject({ tenantId: "t1" });
  });
});
