// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les cookies de preuve de la connexion ne se valent pas entre eux.
//
// Quatre cookies signes servent a la connexion : le defi d'enrolement d'une
// cle de securite (wac_reg), le defi de connexion par cle (wac_login), la
// preuve qu'une cle vient d'etre presentee (wac_fresh) et la preuve qu'un
// second facteur vient d'etre verifie (mfa_fresh). Ce fichier tient la regle
// sur les fonctions que les routes et lib/auth.ts appellent vraiment : chacun
// n'est accepte que la ou il est attendu.
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// lib/webauthn.ts importe la base pour ses autres fonctions ; les fonctions de
// signature testees ici n'y touchent pas.
vi.mock("@/lib/db", () => ({ db: {} }));

import {
  signChallenge,
  signFreshAuth,
  verifyChallenge,
  verifyFreshAuth,
  type UsageDefi,
} from "@/lib/webauthn";
import { signMfaFresh, verifyMfaFresh } from "@/lib/mfa/step-up";

const SECRET = "secret-de-test-au-moins-seize-caracteres";
let secretAvant: string | undefined;

beforeAll(() => {
  secretAvant = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = SECRET;
});

afterAll(() => {
  if (secretAvant === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = secretAvant;
});

const UTILISATEUR = "utilisateur-1";

function defi(usage: UsageDefi): string {
  return signChallenge(
    {
      challenge: "defi-de-test",
      userId: UTILISATEUR,
      expiresAt: Date.now() + 5 * 60 * 1000,
    },
    usage,
  );
}

/** La forme d'avant : signee directement avec AUTH_SECRET, sans usage. */
function ancienneForme(charge: Record<string, unknown>): string {
  const b64 = Buffer.from(JSON.stringify(charge), "utf-8").toString(
    "base64url",
  );
  const mac = createHmac("sha256", Buffer.from(SECRET, "utf-8"))
    .update(b64)
    .digest("base64url");
  return `${b64}.${mac}`;
}

describe("preuve de cle de securite (wac_fresh)", () => {
  it("la preuve emise apres presentation de la cle est acceptee", () => {
    expect(verifyFreshAuth(signFreshAuth(UTILISATEUR), UTILISATEUR)).toBe(true);
  });

  it("ne vaut pas pour un autre compte", () => {
    expect(verifyFreshAuth(signFreshAuth(UTILISATEUR), "utilisateur-2")).toBe(
      false,
    );
  });

  it("un defi de connexion n'est pas une preuve de cle", () => {
    expect(verifyFreshAuth(defi("webauthn-connexion"), UTILISATEUR)).toBe(
      false,
    );
  });

  it("un defi d'enrolement n'est pas une preuve de cle", () => {
    expect(verifyFreshAuth(defi("webauthn-enrolement"), UTILISATEUR)).toBe(
      false,
    );
  });

  it("une preuve de second facteur n'est pas une preuve de cle", () => {
    expect(verifyFreshAuth(signMfaFresh(UTILISATEUR), UTILISATEUR)).toBe(false);
  });

  it("une preuve a l'ancienne forme n'est plus acceptee", () => {
    const ancienne = ancienneForme({
      challenge: "",
      userId: UTILISATEUR,
      expiresAt: Date.now() + 30 * 60 * 1000,
    });
    expect(verifyFreshAuth(ancienne, UTILISATEUR)).toBe(false);
  });

  it("refuse une preuve absente", () => {
    expect(verifyFreshAuth("", UTILISATEUR)).toBe(false);
  });

  it("vaut trente minutes, pas une de plus", () => {
    // Les pages, les actions et les routes de la console de la plateforme
    // lisent toutes cette preuve (lib/acces-console.ts).
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-31T09:00:00.000Z"));
      const preuve = signFreshAuth(UTILISATEUR);
      vi.setSystemTime(new Date("2026-12-31T09:29:59.000Z"));
      expect(verifyFreshAuth(preuve, UTILISATEUR)).toBe(true);
      vi.setSystemTime(new Date("2026-12-31T09:30:00.001Z"));
      expect(verifyFreshAuth(preuve, UTILISATEUR)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("preuve de second facteur (mfa_fresh)", () => {
  it("une preuve de cle n'est pas une preuve de second facteur", () => {
    expect(verifyMfaFresh(signFreshAuth(UTILISATEUR), UTILISATEUR)).toBe(false);
  });

  it("un defi WebAuthn n'est pas une preuve de second facteur", () => {
    expect(verifyMfaFresh(defi("webauthn-connexion"), UTILISATEUR)).toBe(false);
    expect(verifyMfaFresh(defi("webauthn-enrolement"), UTILISATEUR)).toBe(
      false,
    );
  });

  it("une preuve a l'ancienne forme n'est plus acceptee", () => {
    const ancienne = ancienneForme({
      userId: UTILISATEUR,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    expect(verifyMfaFresh(ancienne, UTILISATEUR)).toBe(false);
  });
});

describe("defis WebAuthn (wac_reg, wac_login)", () => {
  it("un defi se relit pour son usage", () => {
    expect(
      verifyChallenge(defi("webauthn-connexion"), "webauthn-connexion")
        ?.challenge,
    ).toBe("defi-de-test");
    expect(
      verifyChallenge(defi("webauthn-enrolement"), "webauthn-enrolement")
        ?.userId,
    ).toBe(UTILISATEUR);
  });

  it("un defi de connexion ne sert pas a enroler une cle, ni l'inverse", () => {
    expect(
      verifyChallenge(defi("webauthn-connexion"), "webauthn-enrolement"),
    ).toBeNull();
    expect(
      verifyChallenge(defi("webauthn-enrolement"), "webauthn-connexion"),
    ).toBeNull();
  });

  it("une preuve de cle ou de second facteur n'est pas un defi", () => {
    for (const usage of [
      "webauthn-connexion",
      "webauthn-enrolement",
    ] as const) {
      expect(verifyChallenge(signFreshAuth(UTILISATEUR), usage)).toBeNull();
      expect(verifyChallenge(signMfaFresh(UTILISATEUR), usage)).toBeNull();
    }
  });

  it("refuse un defi expire", () => {
    const expire = signChallenge(
      {
        challenge: "defi-de-test",
        userId: UTILISATEUR,
        expiresAt: Date.now() - 1,
      },
      "webauthn-connexion",
    );
    expect(verifyChallenge(expire, "webauthn-connexion")).toBeNull();
  });

  it("refuse un defi a l'ancienne forme", () => {
    const ancien = ancienneForme({
      challenge: "defi-de-test",
      userId: UTILISATEUR,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    expect(verifyChallenge(ancien, "webauthn-connexion")).toBeNull();
    expect(verifyChallenge(ancien, "webauthn-enrolement")).toBeNull();
  });
});
