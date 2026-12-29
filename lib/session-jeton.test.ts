// SPDX-License-Identifier: AGPL-3.0-or-later
// La session d'un compte suspendu ou supprimé se ferme partout.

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

  it("retire l'identifiant d'un compte suspendu ou supprimé", () => {
    expect(rappel).toMatch(
      /if \(!dbUser \|\| !dbUser\.isActive\) \{\s+delete token\.uid;/,
    );
  });

  it("ne rend le jeton que par jetonDeSession", () => {
    const retours = rappel.match(/\breturn\b[^;]*;/g) ?? [];
    expect(retours).toEqual(["return jetonDeSession(token);"]);
  });
});
