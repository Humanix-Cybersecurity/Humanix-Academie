// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La page publique /integrations/scim ne dit que ce que le code fait.
//
// Elle annoncait SUPERADMIN parmi les roles attribuables (le code le refuse,
// et c'est voulu) et une adresse "unique par tenant" (elle est unique sur
// toute la plateforme). Ces tests lisent la page et la confrontent au code.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyScimPatch, coerceScimRole } from "@/lib/scim/mapper";

const page = readFileSync(
  join(process.cwd(), "app/integrations/scim/page.tsx"),
  "utf8",
).replace(/\s+/g, " ");

const compte = {
  id: "u1",
  email: "camille@entreprise.example",
  name: "Camille Martin",
  role: "LEARNER",
  service: null,
  isActive: true,
  createdAt: new Date("2026-01-05T08:00:00Z"),
  updatedAt: new Date("2026-01-05T08:00:00Z"),
};

describe("page /integrations/scim : les roles", () => {
  const TOUS = ["LEARNER", "MANAGER", "RSSI", "ADMIN", "SUPERADMIN"];
  const attribuables = TOUS.filter((r) => coerceScimRole(r) === r);
  const note = /notes="(LEARNER[^"]*)"/.exec(page)?.[1] ?? "";

  it("la ligne des roles est lue", () => {
    expect(note).toContain("LEARNER");
  });

  it("annonce exactement les roles que le code attribue", () => {
    const annonces = TOUS.filter((r) => new RegExp(`\\b${r}\\b`).test(note));
    expect(annonces).toEqual(attribuables);
  });

  it("n'annonce jamais SUPERADMIN, que SCIM ne peut pas donner", () => {
    expect(coerceScimRole("SUPERADMIN")).toBe("LEARNER");
    expect(page).not.toContain("SUPERADMIN");
  });
});

describe("page /integrations/scim : l'adresse", () => {
  it("dit l'unicite que le schema impose", () => {
    const schema = readFileSync(
      join(process.cwd(), "prisma/schema.prisma"),
      "utf8",
    );
    const modele = /model User \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? "";
    // Unique sur toute la plateforme, pas par organisation.
    expect(modele).toMatch(/^\s*email\s+String\s+@unique/m);
    expect(page).not.toMatch(/unique par (tenant|organisation)/i);
    expect(page).toContain("unique sur toute la plateforme");
  });
});

describe("page /integrations/scim : ce que PATCH prend en charge", () => {
  const paragraphe =
    /Ce que PATCH prend en charge([\s\S]*?)<\/ul>/.exec(page)?.[1] ?? "";
  const points = [...paragraphe.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(
    (m) => m[1],
  );
  const codesDe = (texte: string) =>
    [...texte.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1]);
  const point = (amorce: string) =>
    points.find((p) => p.trim().startsWith(amorce)) ?? "";

  const operations = codesDe(point("Les opérations")).filter(
    (c) => c !== "path" && c !== "value",
  );
  const pris = codesDe(point("Les attributs"));
  // Dans ce point, ce qui precede "est ignoré" est ignore ; ce qui suit est
  // le conseil (passer par displayName et userName).
  const ignores = codesDe(point("Tout autre chemin").split("est ignoré")[0]);

  const appliquer = (path: string, value: unknown) =>
    applyScimPatch(compte, [{ op: "replace", path, value }]);

  it("les cinq points du paragraphe sont lus", () => {
    expect(points).toHaveLength(5);
    expect(operations).toEqual(["add", "replace", "remove"]);
    expect(pris).toEqual(["active", "userName", "displayName"]);
    expect(ignores).toEqual(["name.givenName", 'emails[type eq "work"].value']);
  });

  it("chaque attribut annonce comme pris en charge change bien le compte", () => {
    for (const path of pris) {
      const update = appliquer(path, path === "active" ? false : "valeur");
      expect(Object.keys(update), `annonce mais ignore : ${path}`).toHaveLength(
        1,
      );
    }
    expect(appliquer("active", false)).toEqual({ isActive: false });
    expect(appliquer("userName", "c.martin@entreprise.example")).toEqual({
      email: "c.martin@entreprise.example",
    });
    expect(appliquer("displayName", "Camille Bernard")).toEqual({
      name: "Camille Bernard",
    });
  });

  it("le role et le service de l'extension sont appliques", () => {
    expect(point("Les attributs")).toMatch(
      /le rôle et le service de l'extension Humanix/,
    );
    const ext = "urn:humanix:scim:schemas:extension:User:1.0";
    expect(
      applyScimPatch(compte, [
        { op: "replace", path: `${ext}:role`, value: "MANAGER" },
        { op: "replace", path: `${ext}:service`, value: "Direction" },
      ]),
    ).toEqual({ role: "MANAGER", service: "Direction" });
  });

  it("chaque chemin dit ignore l'est, sans erreur", () => {
    for (const path of ignores) {
      expect(appliquer(path, "valeur"), `dit ignore : ${path}`).toEqual({});
    }
  });

  it("les operations annoncees sont acceptees, sans casse", () => {
    for (const op of operations) {
      expect(() =>
        applyScimPatch(compte, [
          { op: op.toUpperCase(), path: "active", value: true },
        ]),
      ).not.toThrow();
    }
  });

  it("la forme sans path, annoncee, est lue", () => {
    expect(point("Les opérations")).toMatch(/ou sans \(forme d'Okta/);
    expect(
      applyScimPatch(compte, [{ op: "replace", value: { active: false } }]),
    ).toEqual({ isActive: false });
  });

  it("le refus annonce (erreur 400) est bien un refus", () => {
    expect(point("Une opération mal formée")).toContain("erreur 400");
    expect(() => appliquer("active", "peut-etre")).toThrow();
    expect(() => applyScimPatch(compte, [{ path: "active" }])).toThrow();
  });

  it("la forme en chaine de Microsoft Entra ID est annoncee et lue", () => {
    expect(page).toMatch(/« False » et « True » en chaîne/);
    expect(appliquer("active", "False")).toEqual({ isActive: false });
  });
});
