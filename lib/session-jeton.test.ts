// SPDX-License-Identifier: AGPL-3.0-or-later
// La session d'un compte suspendu ou supprimé se ferme partout, comme celle
// d'un compte qui a changé d'adresse ou d'espace depuis la connexion.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jetonDeSession } from "@/lib/session-jeton";

describe("jetonDeSession", () => {
  it("garde un jeton qui désigne un compte", () => {
    const jeton = { uid: "u1", role: "LEARNER", email: "a@humanix.example" };
    expect(jetonDeSession(jeton)).toBe(jeton);
  });

  it.each<[string, Record<string, unknown>]>([
    ["sans identifiant", { email: "a@humanix.example" }],
    ["avec un identifiant vide", { uid: "", email: "a@humanix.example" }],
    ["avec un identifiant qui n'est pas un texte", { uid: 42 }],
    ["avec un identifiant nul", { uid: null }],
  ])("ne rend rien pour un jeton %s", (_cas, jeton) => {
    expect(jetonDeSession(jeton)).toBeNull();
  });
});

describe("rappel jwt de lib/auth.ts", () => {
  const source = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "auth.ts"),
    "utf8",
  );
  const debut = source.indexOf("    async jwt(params");
  const fin = source.indexOf("    async session(params", debut);
  const rappel = source.slice(debut, fin);

  it("se lit bien dans la source", () => {
    expect(debut).toBeGreaterThan(0);
    expect(fin).toBeGreaterThan(debut);
  });

  // La branche qui relit le compte à chaque requête, après la connexion.
  const relecture = rappel.slice(rappel.indexOf("} else if (token.uid) {"));

  it("retire l'identifiant d'un compte suspendu ou supprimé", () => {
    expect(relecture).toMatch(
      /if \(\s*!dbUser \|\|\s*!dbUser\.isActive \|\|[^)]*\)\s*\) \{\s+delete token\.uid;/,
    );
  });

  it("retire l'identifiant quand la session ne suit plus le compte", () => {
    // Même condition, même branche : lib/session-compte.ts décide.
    expect(relecture).toMatch(
      /!dbUser\.isActive \|\|\s*!sessionSuitLeCompte\(token, dbUser\)\s*\) \{\s+delete token\.uid;/,
    );
    // La relecture demande l'adresse et l'espace du compte, pour comparer.
    const selection = /select: \{([^}]*)\}/.exec(relecture)?.[1] ?? "";
    expect(selection).toMatch(/\btenantId: true\b/);
    expect(selection).toMatch(/\bemail: true\b/);
  });

  it("ne réécrit jamais l'espace ni l'adresse du jeton après la connexion", () => {
    // Les réécrire depuis la base ferait suivre la session : c'est à la
    // connexion, et là seulement, que le jeton les reçoit.
    expect(relecture).not.toMatch(/token\.tenantId\s*=[^=]/);
    expect(rappel).not.toMatch(/token\.email\s*=[^=]/);
    expect(rappel.match(/token\.tenantId\s*=[^=]/g)).toHaveLength(1);
  });

  it("ne rend le jeton que par jetonDeSession", () => {
    const retours = rappel.match(/\breturn\b[^;]*;/g) ?? [];
    expect(retours).toEqual(["return jetonDeSession(token);"]);
  });
});
