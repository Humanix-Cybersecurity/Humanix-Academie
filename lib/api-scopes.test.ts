// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Portees d'une cle d'API. Toute cle valide LIT ; ecrire par SCIM demande la
// portee "scim", qui doit etre ecrite en toutes lettres dans la cle.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  formatScopes,
  parseScopes,
  roleCanCreateScimKey,
  scopesLabel,
  scopesOfNewKey,
} from "./api-scopes";

describe("parseScopes", () => {
  it("toute cle lit, meme sans portee ecrite", () => {
    expect(parseScopes("read")).toEqual(["read"]);
    expect(parseScopes("")).toEqual(["read"]);
    expect(parseScopes(null)).toEqual(["read"]);
    expect(parseScopes(undefined)).toEqual(["read"]);
  });

  it("lit la portee scim, quel que soit le separateur ou la casse", () => {
    expect(parseScopes("read,scim")).toEqual(["read", "scim"]);
    expect(parseScopes("scim")).toEqual(["read", "scim"]);
    expect(parseScopes("read scim")).toEqual(["read", "scim"]);
    expect(parseScopes(" Read , SCIM ")).toEqual(["read", "scim"]);
  });

  it("ignore ce qu'il ne connait pas : une portee inconnue ne donne rien", () => {
    expect(parseScopes("read,write")).toEqual(["read"]);
    expect(parseScopes("admin")).toEqual(["read"]);
    expect(parseScopes("*")).toEqual(["read"]);
    expect(parseScopes("scim:read")).toEqual(["read"]);
    expect(parseScopes("xscim")).toEqual(["read"]);
  });
});

describe("formatScopes et scopesOfNewKey", () => {
  it("ecrit une forme canonique, que parseScopes relit", () => {
    expect(formatScopes(["read"])).toBe("read");
    expect(formatScopes(["scim", "read"])).toBe("read,scim");
    expect(parseScopes(formatScopes(["read", "scim"]))).toEqual([
      "read",
      "scim",
    ]);
  });

  it("une nouvelle cle est en lecture, sauf demande explicite", () => {
    expect(scopesOfNewKey({ scim: false })).toBe("read");
    expect(scopesOfNewKey({ scim: true })).toBe("read,scim");
  });
});

describe("roleCanCreateScimKey", () => {
  it("ADMIN et SUPERADMIN seulement", () => {
    expect(roleCanCreateScimKey("ADMIN")).toBe(true);
    expect(roleCanCreateScimKey("SUPERADMIN")).toBe(true);
    for (const role of [
      "RSSI",
      "MANAGER",
      "LEARNER",
      "admin",
      "",
      null,
      undefined,
    ]) {
      expect(roleCanCreateScimKey(role)).toBe(false);
    }
  });

  it("l'action serveur et la page de la console appliquent cette regle", () => {
    const lire = (chemin: string) =>
      readFileSync(join(process.cwd(), chemin), "utf8");
    expect(lire("app/admin/api-keys/actions.ts")).toContain(
      "if (scim && !roleCanCreateScimKey(role))",
    );
    expect(lire("app/admin/api-keys/page.tsx")).toContain(
      "canCreateScimKey={roleCanCreateScimKey(session?.user?.role)}",
    );
  });
});

describe("scopesLabel", () => {
  it("dit en clair ce que la cle peut faire", () => {
    expect(scopesLabel("read")).toBe("Lecture");
    expect(scopesLabel("read:events")).toBe("Lecture");
    expect(scopesLabel("read,scim")).toBe("Lecture et écriture SCIM");
  });
});
