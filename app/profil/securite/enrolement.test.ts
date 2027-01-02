// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Qui peut toucher au second facteur d'un compte, et dans quel etat.
//
// Deux regles tenues ici :
//  - une session « en attente » de second facteur ne peut qu'une chose :
//    configurer le second facteur quand le compte n'en a pas encore (cas de
//    l'obligation posee par l'organisation). Toutes les autres actions de ce
//    fichier lisent `auth()`, qui ne la rend pas ;
//  - un second facteur actif ne se remplace pas par un nouvel enrolement. Il
//    se desactive d'abord (mot de passe, refus s'il est impose) ou se fait
//    reinitialiser par un administrateur.
import { beforeEach, describe, expect, it, vi } from "vitest";

// Deux lecteurs de session, comme dans lib/auth.ts : le garde (null pour une
// session en attente) et le brut.
const sessionGardee = vi.fn();
const sessionBrute = vi.fn();
vi.mock("@/lib/auth", () => ({
  auth: () => sessionGardee(),
  sessionAvantSecondFacteur: () => sessionBrute(),
}));

const marqueursPoses: string[] = [];
vi.mock("@/lib/mfa/cookie", () => ({
  poserMarqueurEnrolement: async (userId: string) => {
    marqueursPoses.push(userId);
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
}));

const verifTotp = vi.fn();
vi.mock("@/lib/totp", () => ({
  generateTotpSecret: () => "NOUVEAUSECRET",
  verifyTotpCode: (secret: string, code: string) => verifTotp(secret, code),
  buildOtpAuthUri: () => "otpauth://totp/essai",
}));

const verifMotDePasse = vi.fn();
vi.mock("@/lib/password", () => ({
  hashPassword: (p: string) => `hash:${p}`,
  verifyPassword: (p: string, h: string) => verifMotDePasse(p, h),
  validatePasswordPolicy: () => ({ ok: true }),
  generateBackupCodes: (n: number) => ({
    plain: Array.from({ length: n }, (_, i) => `CODE-${i}`),
    hashedJson: "[]",
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: () => ({ ok: true }),
}));
vi.mock("@/lib/password-reset", () => ({
  createPasswordResetToken: vi.fn(),
  consumePasswordResetToken: vi.fn(),
  hashIp: () => "ip",
}));
vi.mock("@/lib/audit", () => ({
  auditLog: async () => true,
  AuditActions: new Proxy({}, { get: (_c, nom) => String(nom) }),
}));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(),
  isEmailConfigured: () => false,
}));

type Compte = {
  mfaEnabled: boolean;
  mfaSecret: string | null;
  mfaForced: boolean;
  passwordHash: string | null;
};
const base = {
  compte: null as Compte | null,
  ecritures: [] as Array<{ methode: string; args: unknown }>,
};
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: async () => (base.compte ? { ...base.compte } : null),
      update: async (args: { data: Partial<Compte> }) => {
        base.ecritures.push({ methode: "update", args });
        if (base.compte) Object.assign(base.compte, args.data);
        return {};
      },
      // La condition de la requete est rejouee ici : c'est elle qui refuse de
      // remplacer un second facteur actif.
      updateMany: async (args: {
        where: { mfaEnabled?: boolean };
        data: Partial<Compte>;
      }) => {
        base.ecritures.push({ methode: "updateMany", args });
        if (!base.compte) return { count: 0 };
        if (
          args.where.mfaEnabled !== undefined &&
          base.compte.mfaEnabled !== args.where.mfaEnabled
        ) {
          return { count: 0 };
        }
        Object.assign(base.compte, args.data);
        return { count: 1 };
      },
    },
  },
}));

import {
  confirmMfaEnrollment,
  disableMfa,
  regenerateBackupCodes,
  setPassword,
  startMfaEnrollment,
} from "./actions";

const utilisateur = {
  user: { id: "u1", email: "essai@entreprise.example", role: "LEARNER" },
};

function form(champs: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(champs)) fd.set(k, v);
  return fd;
}

/** Session en attente : le lecteur garde ne la rend pas, le brut si. */
function sessionEnAttente() {
  sessionGardee.mockResolvedValue(null);
  sessionBrute.mockResolvedValue({
    user: { ...utilisateur.user, mfaPending: true },
  });
}

/** Session ordinaire : les deux lecteurs la rendent. */
function sessionOrdinaire() {
  sessionGardee.mockResolvedValue(utilisateur);
  sessionBrute.mockResolvedValue(utilisateur);
}

beforeEach(() => {
  base.compte = null;
  base.ecritures = [];
  marqueursPoses.length = 0;
  sessionGardee.mockReset();
  sessionBrute.mockReset();
  verifTotp.mockReset();
  verifMotDePasse.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("startMfaEnrollment", () => {
  it("prepare un secret quand le compte n'a pas de second facteur", async () => {
    sessionOrdinaire();
    base.compte = {
      mfaEnabled: false,
      mfaSecret: null,
      mfaForced: false,
      passwordHash: "h",
    };
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(true);
    expect(res.secret).toBe("NOUVEAUSECRET");
    expect(base.compte.mfaSecret).toBe("NOUVEAUSECRET");
  });

  it("refuse de remplacer un second facteur actif et ne rend aucun secret", async () => {
    sessionOrdinaire();
    base.compte = {
      mfaEnabled: true,
      mfaSecret: "SECRETACTIF",
      mfaForced: false,
      passwordHash: "h",
    };
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(false);
    expect(res.secret).toBeUndefined();
    expect(res.otpauthUri).toBeUndefined();
    expect(base.compte.mfaSecret).toBe("SECRETACTIF");
    expect(base.compte.mfaEnabled).toBe(true);
  });

  it("la condition est dans la requete, pas dans une lecture prealable", async () => {
    sessionOrdinaire();
    base.compte = {
      mfaEnabled: false,
      mfaSecret: null,
      mfaForced: false,
      passwordHash: "h",
    };
    await startMfaEnrollment();
    expect(base.ecritures).toHaveLength(1);
    expect(base.ecritures[0].methode).toBe("updateMany");
    expect(base.ecritures[0].args).toMatchObject({
      where: { id: "u1", mfaEnabled: false },
    });
    // Le drapeau n'est plus ecrit : il n'y a rien a desactiver ici.
    expect(
      (base.ecritures[0].args as { data: object }).data,
    ).not.toHaveProperty("mfaEnabled");
  });

  it("une session en attente peut configurer un second facteur impose", async () => {
    sessionEnAttente();
    base.compte = {
      mfaEnabled: false,
      mfaSecret: null,
      mfaForced: true,
      passwordHash: null,
    };
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(true);
  });

  it("une session en attente ne remplace pas un second facteur actif", async () => {
    sessionEnAttente();
    base.compte = {
      mfaEnabled: true,
      mfaSecret: "SECRETACTIF",
      mfaForced: true,
      passwordHash: null,
    };
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(false);
    expect(res.secret).toBeUndefined();
    expect(base.compte.mfaSecret).toBe("SECRETACTIF");
  });

  it("refuse sans session", async () => {
    sessionGardee.mockResolvedValue(null);
    sessionBrute.mockResolvedValue(null);
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(false);
    expect(base.ecritures).toEqual([]);
  });

  it("refuse une session sans identifiant de compte, sans rien ecrire", async () => {
    sessionGardee.mockResolvedValue(null);
    sessionBrute.mockResolvedValue({
      user: { email: "sans-identifiant@humanix.example" },
    });
    const res = await startMfaEnrollment();
    expect(res.ok).toBe(false);
    expect(base.ecritures).toEqual([]);
  });
});

describe("confirmMfaEnrollment", () => {
  it("active le second facteur sur un code juste et pose le marqueur", async () => {
    sessionEnAttente();
    base.compte = {
      mfaEnabled: false,
      mfaSecret: "ENCOURS",
      mfaForced: true,
      passwordHash: null,
    };
    verifTotp.mockReturnValue(true);
    const res = await confirmMfaEnrollment(form({ code: "123456" }));
    expect(res.ok).toBe(true);
    expect(res.backupCodes).toHaveLength(10);
    expect(base.compte.mfaEnabled).toBe(true);
    expect(marqueursPoses).toEqual(["u1"]);
  });

  it("ne pose aucun marqueur sur un code faux", async () => {
    sessionEnAttente();
    base.compte = {
      mfaEnabled: false,
      mfaSecret: "ENCOURS",
      mfaForced: true,
      passwordHash: null,
    };
    verifTotp.mockReturnValue(false);
    const res = await confirmMfaEnrollment(form({ code: "000000" }));
    expect(res.ok).toBe(false);
    expect(base.compte.mfaEnabled).toBe(false);
    expect(marqueursPoses).toEqual([]);
  });

  it("refuse un compte dont le second facteur est deja actif", async () => {
    // Sinon un code juste ferait rendre dix nouveaux codes de secours et le
    // marqueur, sans passer par la verification prevue pour ce cas.
    sessionEnAttente();
    base.compte = {
      mfaEnabled: true,
      mfaSecret: "SECRETACTIF",
      mfaForced: false,
      passwordHash: null,
    };
    verifTotp.mockReturnValue(true);
    const res = await confirmMfaEnrollment(form({ code: "123456" }));
    expect(res.ok).toBe(false);
    expect(res.backupCodes).toBeUndefined();
    expect(marqueursPoses).toEqual([]);
    expect(verifTotp).not.toHaveBeenCalled();
  });
});

describe("les autres actions refusent une session en attente", () => {
  const compteActif: Compte = {
    mfaEnabled: true,
    mfaSecret: "SECRETACTIF",
    mfaForced: false,
    passwordHash: null,
  };

  it("regenerateBackupCodes ne rend aucun code", async () => {
    sessionEnAttente();
    base.compte = { ...compteActif };
    const res = await regenerateBackupCodes();
    expect(res.ok).toBe(false);
    expect(res.backupCodes).toBeUndefined();
    expect(base.ecritures).toEqual([]);
  });

  it("disableMfa ne desactive rien", async () => {
    sessionEnAttente();
    base.compte = { ...compteActif };
    const res = await disableMfa(form({ password: "" }));
    expect(res.ok).toBe(false);
    expect(base.compte.mfaEnabled).toBe(true);
    expect(base.ecritures).toEqual([]);
  });

  it("setPassword ne pose aucun mot de passe", async () => {
    sessionEnAttente();
    base.compte = { ...compteActif };
    await expect(
      setPassword(
        form({
          currentPassword: "",
          newPassword: "Un-mot-de-passe-long-2026",
          newPasswordConfirm: "Un-mot-de-passe-long-2026",
        }),
      ),
    ).rejects.toThrow("unauthorized");
    expect(base.ecritures).toEqual([]);
  });

  it("temoin : la meme session, second facteur prouve, regenere ses codes", async () => {
    sessionOrdinaire();
    base.compte = { ...compteActif };
    const res = await regenerateBackupCodes();
    expect(res.ok).toBe(true);
    expect(res.backupCodes).toHaveLength(10);
  });
});
