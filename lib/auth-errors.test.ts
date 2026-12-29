// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  CODES_CONNEXION,
  codeErreurConnexion,
  humanizeAuthError,
} from "@/lib/auth-errors";

describe("codeErreurConnexion", () => {
  it.each(CODES_CONNEXION)("un code metier connu prime : %s", (code) => {
    expect(codeErreurConnexion({ error: "CredentialsSignin", code })).toBe(
      code,
    );
  });

  it("le code par defaut d'Auth.js laisse la place au type", () => {
    expect(
      codeErreurConnexion({ error: "CredentialsSignin", code: "credentials" }),
    ).toBe("CredentialsSignin");
  });

  it("un code inconnu ne remplace pas le type", () => {
    expect(
      codeErreurConnexion({ error: "CredentialsSignin", code: "autre-chose" }),
    ).toBe("CredentialsSignin");
  });

  it("sans code, on lit le type", () => {
    expect(codeErreurConnexion({ error: "Configuration" })).toBe(
      "Configuration",
    );
    expect(codeErreurConnexion({ error: "AccessDenied", code: null })).toBe(
      "AccessDenied",
    );
  });

  it("une reponse vide ne casse rien", () => {
    expect(codeErreurConnexion(null)).toBe("");
    expect(codeErreurConnexion(undefined)).toBe("");
    expect(codeErreurConnexion({})).toBe("");
  });
});

describe("humanizeAuthError", () => {
  it("chaque code metier a son propre message", () => {
    const messages = CODES_CONNEXION.map((c) => humanizeAuthError(c));
    expect(new Set(messages).size).toBe(CODES_CONNEXION.length);
    for (const m of messages) {
      expect(m).not.toBe(humanizeAuthError("Configuration"));
      expect(m).not.toBe(humanizeAuthError("code-inconnu"));
    }
  });

  it("le code du second facteur est demande en clair", () => {
    expect(humanizeAuthError("MfaRequired")).toMatch(/code/i);
  });

  it("retrouve un code dans un message enchaine par Auth.js", () => {
    expect(
      humanizeAuthError(
        "AccountLocked. Read more at https://errors.authjs.dev#credentialssignin",
      ),
    ).toBe(humanizeAuthError("AccountLocked"));
  });

  it("ne montre jamais un code technique inconnu", () => {
    expect(humanizeAuthError("code-inconnu")).not.toMatch(/code-inconnu/);
    expect(humanizeAuthError(null)).toMatch(/Réessayez/);
  });
});
