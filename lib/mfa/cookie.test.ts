// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Pose et effacement des cookies du second facteur. Le point tenu ici : a la
// deconnexion, chaque preuve est effacee avec les attributs de sa pose. Un
// cookie efface avec un autre domaine ou un autre chemin resterait en place.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Pose = { nom: string; valeur: string; options: Record<string, unknown> };
const boite = { poses: [] as Pose[], lus: new Map<string, string>() };
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (nom: string, valeur: string, options: Record<string, unknown>) => {
      boite.poses.push({ nom, valeur, options });
    },
    get: (nom: string) =>
      boite.lus.has(nom) ? { value: boite.lus.get(nom) } : undefined,
  }),
}));

// lib/webauthn.ts charge la base : on ne lui prend que le nom du cookie.
vi.mock("@/lib/db", () => ({ db: {} }));

import {
  effacerMarqueurEnrolement,
  effacerPreuvesDeSession,
  enrolementVientDEtreConfirme,
  poserCookieMfaFresh,
  poserMarqueurEnrolement,
} from "./cookie";
import { verifierEnrolementConfirme, verifyMfaFresh } from "./step-up";

const SECRET = "secret-de-test-au-moins-seize-caracteres";
const AVANT = { ...process.env };

beforeEach(() => {
  boite.poses = [];
  boite.lus = new Map();
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://humanix.example");
  vi.stubEnv("AUTH_URL", "https://humanix.example");
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.env = { ...AVANT };
});

function pose(nom: string): Pose {
  const trouvees = boite.poses.filter((p) => p.nom === nom);
  expect(trouvees).toHaveLength(1);
  return trouvees[0];
}

describe("effacerPreuvesDeSession", () => {
  it("efface les trois preuves, et rien d'autre", async () => {
    await effacerPreuvesDeSession();
    expect(boite.poses.map((p) => p.nom).sort()).toEqual([
      "mfa_enrol",
      "mfa_fresh",
      "wac_fresh",
    ]);
    for (const p of boite.poses) {
      expect(p.valeur).toBe("");
      expect(p.options.maxAge).toBe(0);
      expect(p.options.path).toBe("/");
      expect(p.options.httpOnly).toBe(true);
    }
  });

  it("efface mfa_fresh avec le domaine et les attributs de sa pose", async () => {
    await poserCookieMfaFresh("u1");
    const posee = pose("mfa_fresh");
    boite.poses = [];
    await effacerPreuvesDeSession();
    const effacee = pose("mfa_fresh");
    // Un domaine partage est bien en jeu, sinon le test ne prouverait rien.
    expect(posee.options.domain).toBe(".humanix.example");
    for (const attribut of ["domain", "path", "secure", "sameSite"]) {
      expect(effacee.options[attribut]).toEqual(posee.options[attribut]);
    }
  });

  it("efface le marqueur d'enrolement avec les attributs de sa pose", async () => {
    await poserMarqueurEnrolement("u1");
    const posee = pose("mfa_enrol");
    boite.poses = [];
    await effacerPreuvesDeSession();
    const effacee = pose("mfa_enrol");
    expect(posee.options.domain).toBeUndefined();
    for (const attribut of ["domain", "path", "secure", "sameSite"]) {
      expect(effacee.options[attribut]).toEqual(posee.options[attribut]);
    }
  });

  it("efface la preuve de cle sur l'hote, comme elle est posee", async () => {
    // Attributs de app/api/webauthn/login/verify/route.ts.
    await effacerPreuvesDeSession();
    const effacee = pose("wac_fresh");
    expect(effacee.options.domain).toBeUndefined();
    expect(effacee.options.sameSite).toBe("strict");
    expect(effacee.options.secure).toBe(true);
  });

  it("sans domaine partage, mfa_fresh s'efface sur l'hote", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("AUTH_URL", "http://localhost:3000");
    await poserCookieMfaFresh("u1");
    const posee = pose("mfa_fresh");
    boite.poses = [];
    await effacerPreuvesDeSession();
    const effacee = pose("mfa_fresh");
    expect(effacee.options.domain).toEqual(posee.options.domain);
    expect(effacee.options.secure).toEqual(posee.options.secure);
  });
});

describe("pose des preuves", () => {
  it("mfa_fresh porte une preuve valable pour le compte, douze heures", async () => {
    await poserCookieMfaFresh("u1");
    const posee = pose("mfa_fresh");
    expect(verifyMfaFresh(posee.valeur, "u1")).toBe(true);
    expect(verifyMfaFresh(posee.valeur, "u2")).toBe(false);
    expect(posee.options.maxAge).toBe(12 * 60 * 60);
    expect(posee.options.httpOnly).toBe(true);
  });

  it("le marqueur d'enrolement vaut un quart d'heure, sur l'hote", async () => {
    await poserMarqueurEnrolement("u1");
    const posee = pose("mfa_enrol");
    expect(verifierEnrolementConfirme(posee.valeur, "u1")).toBe(true);
    expect(posee.options.maxAge).toBe(15 * 60);
    expect(posee.options.sameSite).toBe("strict");
    expect(posee.options.httpOnly).toBe(true);
  });

  it("le marqueur se relit pour son compte seulement", async () => {
    await poserMarqueurEnrolement("u1");
    boite.lus.set("mfa_enrol", pose("mfa_enrol").valeur);
    expect(await enrolementVientDEtreConfirme("u1")).toBe(true);
    expect(await enrolementVientDEtreConfirme("u2")).toBe(false);
    boite.lus.clear();
    expect(await enrolementVientDEtreConfirme("u1")).toBe(false);
  });

  it("effacerMarqueurEnrolement n'efface que le marqueur", async () => {
    await effacerMarqueurEnrolement();
    expect(boite.poses.map((p) => p.nom)).toEqual(["mfa_enrol"]);
    expect(boite.poses[0].options.maxAge).toBe(0);
  });
});
