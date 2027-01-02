// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Contrat des actions du step-up. Le point sensible : le cookie mfa_fresh ne
// doit etre pose que lorsqu'un second facteur vient d'etre prouve, jamais
// avant. On verifie aussi le frein anti-enumeration et la trace d'audit.
//
// Ces actions servent les sessions « en attente » : elles lisent la session
// brute (sessionAvantSecondFacteur), pas `auth()`, qui ne les rend pas.

import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({
  // Le lecteur garde ne rend rien pour une session en attente : si une action
  // s'en servait, elle refuserait tout le monde ici.
  auth: async () => null,
  sessionAvantSecondFacteur: () => session(),
}));

const cookiePoses: string[] = [];
// Le marqueur que confirmMfaEnrollment pose apres avoir verifie un code.
const marqueur = { pourCompte: null as string | null, effacements: 0 };
vi.mock("@/lib/mfa/cookie", () => ({
  poserCookieMfaFresh: (userId: string) => {
    cookiePoses.push(userId);
    return Promise.resolve();
  },
  enrolementVientDEtreConfirme: async (userId: string) =>
    marqueur.pourCompte === userId,
  effacerMarqueurEnrolement: async () => {
    marqueur.effacements += 1;
    marqueur.pourCompte = null;
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
}));

const verifTotp = vi.fn();
vi.mock("@/lib/totp", () => ({
  verifyTotpCode: (secret: string, code: string) => verifTotp(secret, code),
}));

const consomme = vi.fn();
vi.mock("@/lib/password", () => ({
  consumeBackupCode: (code: string, hash: string) => consomme(code, hash),
}));

const frein = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (key: string, limit: number, windowMs: number) =>
    frein(key, limit, windowMs),
}));

const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
  AuditActions: {
    USER_LOGIN_SUCCESS: "USER_LOGIN_SUCCESS",
    USER_LOGIN_FAILED: "USER_LOGIN_FAILED",
  },
  AuditOutcomes: { SUCCESS: "SUCCESS", FAILURE: "FAILURE" },
}));

type Utilisateur = {
  email: string;
  role: string;
  tenantId: string | null;
  mfaEnabled: boolean;
  mfaSecret: string | null;
  mfaBackupCodesHash: string | null;
};
const base = { user: null as Utilisateur | null, updates: [] as unknown[] };
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: async () => (base.user ? { ...base.user } : null),
      update: async (a: unknown) => {
        base.updates.push(a);
        return {};
      },
    },
  },
}));

import { verifierCodeStepUp, ouvrirApresEnrolement } from "./actions";

function form(code: string): FormData {
  const fd = new FormData();
  fd.set("code", code);
  return fd;
}

const utilisateurActif: Utilisateur = {
  email: "sophie@demo-pme.fr",
  role: "LEARNER",
  tenantId: "t1",
  mfaEnabled: true,
  mfaSecret: "SECRET",
  mfaBackupCodesHash: null,
};

beforeEach(() => {
  cookiePoses.length = 0;
  marqueur.pourCompte = null;
  marqueur.effacements = 0;
  base.user = null;
  base.updates = [];
  session.mockReset();
  verifTotp.mockReset();
  consomme.mockReset();
  frein.mockReset();
  audit.mockReset();
  frein.mockReturnValue({ ok: true });
  session.mockResolvedValue({ user: { id: "u1" } });
});

describe("verifierCodeStepUp", () => {
  it("refuse sans session et ne pose aucun cookie", async () => {
    session.mockResolvedValue(null);
    const res = await verifierCodeStepUp(form("123456"));
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse quand le frein est atteint, sans toucher la base", async () => {
    frein.mockReturnValue({ ok: false, retryAfter: 60 });
    const res = await verifierCodeStepUp(form("123456"));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/essais/i);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse un code vide", async () => {
    base.user = utilisateurActif;
    const res = await verifierCodeStepUp(form("   "));
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse quand la 2FA n'est pas active pour ce compte", async () => {
    base.user = { ...utilisateurActif, mfaEnabled: false };
    const res = await verifierCodeStepUp(form("123456"));
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("pose le cookie et trace le succes sur un code TOTP valide", async () => {
    base.user = utilisateurActif;
    verifTotp.mockReturnValue(true);
    const res = await verifierCodeStepUp(form("123456"));
    expect(res.ok).toBe(true);
    expect(cookiePoses).toEqual(["u1"]);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "SUCCESS" }),
    );
  });

  it("refuse un code invalide, ne pose pas de cookie et trace l'echec", async () => {
    base.user = utilisateurActif;
    verifTotp.mockReturnValue(false);
    const res = await verifierCodeStepUp(form("000000"));
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "FAILURE" }),
    );
  });

  it("accepte un code de secours, consomme le hash et pose le cookie", async () => {
    base.user = {
      ...utilisateurActif,
      mfaBackupCodesHash: '["h1","h2"]',
    };
    verifTotp.mockReturnValue(false);
    consomme.mockReturnValue({ newHashedJson: '["h2"]' });
    const res = await verifierCodeStepUp(form("BACKUP-CODE1"));
    expect(res.ok).toBe(true);
    expect(cookiePoses).toEqual(["u1"]);
    expect(base.updates).toHaveLength(1);
  });
});

describe("ouvrirApresEnrolement", () => {
  it("refuse sans session", async () => {
    session.mockResolvedValue(null);
    marqueur.pourCompte = "u1";
    const res = await ouvrirApresEnrolement();
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse sans marqueur, meme quand la 2FA est active", async () => {
    // L'action ne verifie aucun code : sans la trace d'un code tout juste
    // verifie, elle n'ouvre rien. La personne repasse par la saisie.
    base.user = utilisateurActif;
    const res = await ouvrirApresEnrolement();
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse le marqueur d'un autre compte", async () => {
    base.user = utilisateurActif;
    marqueur.pourCompte = "u2";
    const res = await ouvrirApresEnrolement();
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("refuse si la 2FA n'est pas active, marqueur ou non", async () => {
    base.user = { ...utilisateurActif, mfaEnabled: false };
    marqueur.pourCompte = "u1";
    const res = await ouvrirApresEnrolement();
    expect(res.ok).toBe(false);
    expect(cookiePoses).toEqual([]);
  });

  it("avec le marqueur, pose le cookie puis efface le marqueur", async () => {
    base.user = utilisateurActif;
    marqueur.pourCompte = "u1";
    const res = await ouvrirApresEnrolement();
    expect(res.ok).toBe(true);
    expect(cookiePoses).toEqual(["u1"]);
    expect(marqueur.effacements).toBe(1);
  });

  it("le marqueur ne sert qu'une fois", async () => {
    base.user = utilisateurActif;
    marqueur.pourCompte = "u1";
    expect((await ouvrirApresEnrolement()).ok).toBe(true);
    expect((await ouvrirApresEnrolement()).ok).toBe(false);
    expect(cookiePoses).toEqual(["u1"]);
  });
});
