// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une adresse n'est dite vérifiée que lorsque quelqu'un a reçu un courrier à
// cette adresse et l'a montré. L'inscription en libre-service ne demande
// qu'une adresse et un mot de passe : elle ne prouve rien de tel.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const racine = process.cwd();
const sansCommentaires = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("inscription en libre-service", () => {
  const source = readFileSync(join(racine, "app/signup/actions.ts"), "utf8");
  const creation =
    /tx\.user\.create\(\{[\s\S]*?\n {4}\}\);/.exec(source)?.[0] ?? "";

  it("la création du compte se lit dans la source", () => {
    expect(creation).toContain("passwordHash");
    expect(creation).toContain("role: Role.ADMIN");
  });

  it("ne déclare pas l'adresse vérifiée", () => {
    expect(sansCommentaires(creation)).not.toMatch(/emailVerified/);
  });
});

describe("aucune création de compte ne déclare l'adresse vérifiée", () => {
  const fichiers = ["app", "lib"].flatMap((dossier) =>
    (readdirSync(join(racine, dossier), { recursive: true }) as string[])
      .map((f) => join(dossier, f).split("\\").join("/"))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
  );
  const quiDeclarent = fichiers.filter((f) =>
    /emailVerified:\s*new Date\(/.test(
      sansCommentaires(readFileSync(join(racine, f), "utf8")),
    ),
  );

  it("les sources se lisent", () => {
    expect(fichiers.length).toBeGreaterThan(500);
    expect(fichiers).toContain("app/signup/actions.ts");
  });

  it("hors la connexion simulée du mode développement, qui tient lieu de lien", () => {
    expect(quiDeclarent).toEqual(["lib/auth.ts"]);
    const auth = readFileSync(join(racine, "lib/auth.ts"), "utf8");
    const debut = auth.indexOf("if (isDevMode()) {");
    const fin = auth.indexOf('id: "password"', debut);
    expect(debut).toBeGreaterThan(0);
    expect(fin).toBeGreaterThan(debut);
    const occurrences = [...auth.matchAll(/emailVerified:\s*new Date\(/g)].map(
      (m) => m.index,
    );
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toBeGreaterThan(debut);
    expect(occurrences[0]).toBeLessThan(fin);
  });
});
