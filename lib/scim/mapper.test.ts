// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests du mapper SCIM ↔ Prisma.
// Critique : SCIM est l'interface de provisioning enterprise (Entra, Okta).
// Une regression ici = Active Directory ne sync plus = client enterprise furieux.
// Conformité RFC 7643/7644.

import { describe, it, expect } from "vitest";
import {
  prismaToScim,
  scimToPrismaCreate,
  applyScimPatch,
  coerceScimRole,
  parseScimBoolean,
  ScimPatchError,
} from "./mapper";
import { SCIM_SCHEMAS } from "./types";

const HUMANIX_EXT = SCIM_SCHEMAS.HUMANIX_USER;

const samplePrismaUser = {
  id: "user_123",
  email: "florian@humanix.example",
  name: "Florian DURANO",
  role: "ADMIN",
  service: "Direction",
  isActive: true,
  createdAt: new Date("2026-01-15T10:00:00Z"),
  updatedAt: new Date("2026-05-04T12:30:00Z"),
};

describe("prismaToScim", () => {
  it("expose les schémas obligatoires (Core User + extension Humanix)", () => {
    const scim = prismaToScim(samplePrismaUser, "https://humanix.example");
    expect(scim.schemas).toContain(SCIM_SCHEMAS.USER);
    expect(scim.schemas).toContain(HUMANIX_EXT);
  });

  it("mappe id, userName, email, displayName correctement", () => {
    const scim = prismaToScim(samplePrismaUser, "https://humanix.example");
    expect(scim.id).toBe("user_123");
    expect(scim.userName).toBe("florian@humanix.example");
    expect(scim.displayName).toBe("Florian DURANO");
    expect(scim.emails?.[0].value).toBe("florian@humanix.example");
    expect(scim.emails?.[0].primary).toBe(true);
    expect(scim.emails?.[0].type).toBe("work");
  });

  it("découpe le nom en givenName / familyName (RFC 7643 §4.1.2)", () => {
    const scim = prismaToScim(samplePrismaUser, "https://humanix.example");
    expect(scim.name?.givenName).toBe("Florian");
    expect(scim.name?.familyName).toBe("DURANO");
    expect(scim.name?.formatted).toBe("Florian DURANO");
  });

  it("gère un nom mononym (un seul mot)", () => {
    const scim = prismaToScim(
      { ...samplePrismaUser, name: "Madonna" },
      "https://humanix.example",
    );
    expect(scim.name?.givenName).toBe("Madonna");
    expect(scim.name?.familyName).toBeUndefined();
  });

  it("gère un nom null (utilise email comme displayName)", () => {
    const scim = prismaToScim(
      { ...samplePrismaUser, name: null },
      "https://humanix.example",
    );
    expect(scim.displayName).toBe("florian@humanix.example");
    expect(scim.name).toBeUndefined();
  });

  it("expose role et service dans l'extension Humanix", () => {
    const scim = prismaToScim(samplePrismaUser, "https://humanix.example");
    const ext = (scim as Record<string, unknown>)[HUMANIX_EXT] as {
      role: string;
      service: string;
    };
    expect(ext.role).toBe("ADMIN");
    expect(ext.service).toBe("Direction");
  });

  it("inclut un meta.location pointant vers l'API SCIM", () => {
    const scim = prismaToScim(samplePrismaUser, "https://api.humanix.example");
    expect(scim.meta?.location).toBe(
      "https://api.humanix.example/scim/v2/Users/user_123",
    );
    expect(scim.meta?.resourceType).toBe("User");
  });

  it("inclut un version ETag basé sur updatedAt (concurrence optimiste)", () => {
    const scim = prismaToScim(samplePrismaUser, "https://api.humanix.example");
    expect(scim.meta?.version).toMatch(/^W\/"\d+"$/);
  });
});

describe("coerceScimRole (anti-escalade SUPERADMIN via IdP)", () => {
  it("accepte les roles tenant standards", () => {
    expect(coerceScimRole("LEARNER")).toBe("LEARNER");
    expect(coerceScimRole("manager")).toBe("MANAGER");
    expect(coerceScimRole("Rssi")).toBe("RSSI");
    expect(coerceScimRole("ADMIN")).toBe("ADMIN");
  });

  it("RETROGRADE SUPERADMIN en LEARNER (jamais provisionnable par un IdP)", () => {
    expect(coerceScimRole("SUPERADMIN")).toBe("LEARNER");
    expect(coerceScimRole("superadmin")).toBe("LEARNER");
  });

  it("retombe sur LEARNER pour toute valeur inconnue ou non-string", () => {
    expect(coerceScimRole("root")).toBe("LEARNER");
    expect(coerceScimRole("")).toBe("LEARNER");
    expect(coerceScimRole(undefined)).toBe("LEARNER");
    expect(coerceScimRole(42)).toBe("LEARNER");
  });

  it("un payload SCIM tentant SUPERADMIN ne cree pas un SUPERADMIN", () => {
    const created = scimToPrismaCreate({
      userName: "evil@acme.fr",
      [HUMANIX_EXT]: { role: "SUPERADMIN" },
    });
    expect(created?.role).toBe("LEARNER");
  });

  it("un PATCH tentant SUPERADMIN est neutralise", () => {
    const update = applyScimPatch(samplePrismaUser, [
      {
        op: "replace",
        path: `${HUMANIX_EXT}:role`,
        value: "SUPERADMIN",
      },
    ]);
    expect(update.role).toBe("LEARNER");
  });
});

describe("scimToPrismaCreate", () => {
  it("retourne null si payload null/undefined/non-objet", () => {
    expect(scimToPrismaCreate(null)).toBe(null);
    expect(scimToPrismaCreate(undefined)).toBe(null);
    expect(scimToPrismaCreate("string")).toBe(null);
    expect(scimToPrismaCreate(42)).toBe(null);
  });

  it("retourne null si userName manquant", () => {
    expect(scimToPrismaCreate({ emails: [] })).toBe(null);
  });

  it("crée un user avec userName comme email si pas d'emails fournis", () => {
    const r = scimToPrismaCreate({ userName: "user@example.com" });
    expect(r).not.toBe(null);
    expect(r?.email).toBe("user@example.com");
  });

  it("préfère l'email primary à l'userName", () => {
    const r = scimToPrismaCreate({
      userName: "login_id",
      emails: [
        { value: "alt@example.com", primary: false },
        { value: "primary@example.com", primary: true },
      ],
    });
    expect(r?.email).toBe("primary@example.com");
  });

  it("extrait le displayName en priorité", () => {
    const r = scimToPrismaCreate({
      userName: "user@x.fr",
      displayName: "Alice Dupont",
      name: { givenName: "Alice", familyName: "Dupont" },
    });
    expect(r?.name).toBe("Alice Dupont");
  });

  it("fallback sur name.formatted puis givenName + familyName", () => {
    const r1 = scimToPrismaCreate({
      userName: "u@x.fr",
      name: { formatted: "John Doe" },
    });
    expect(r1?.name).toBe("John Doe");

    const r2 = scimToPrismaCreate({
      userName: "u@x.fr",
      name: { givenName: "Jane", familyName: "Smith" },
    });
    expect(r2?.name).toBe("Jane Smith");
  });

  it("active=true par défaut si non fourni", () => {
    const r = scimToPrismaCreate({ userName: "u@x.fr" });
    expect(r?.isActive).toBe(true);
  });

  it("active=false si explicitement passé", () => {
    const r = scimToPrismaCreate({ userName: "u@x.fr", active: false });
    expect(r?.isActive).toBe(false);
  });

  it("role par défaut LEARNER si extension absente", () => {
    const r = scimToPrismaCreate({ userName: "u@x.fr" });
    expect(r?.role).toBe("LEARNER");
  });

  it("extrait role + service de l'extension Humanix", () => {
    const r = scimToPrismaCreate({
      userName: "u@x.fr",
      [HUMANIX_EXT]: { role: "MANAGER", service: "RH" },
    });
    expect(r?.role).toBe("MANAGER");
    expect(r?.service).toBe("RH");
  });
});

describe("applyScimPatch", () => {
  it("op:replace active=false → isActive: false", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path: "active", value: false },
    ]);
    expect(update.isActive).toBe(false);
  });

  it("op:remove active → isActive: false", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "remove", path: "active" },
    ]);
    expect(update.isActive).toBe(false);
  });

  it("op:replace displayName → name", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path: "displayName", value: "New Name" },
    ]);
    expect(update.name).toBe("New Name");
  });

  it("op:replace userName → email", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path: "userName", value: "new@x.fr" },
    ]);
    expect(update.email).toBe("new@x.fr");
  });

  it("op:replace sur extension role", () => {
    const path = `${HUMANIX_EXT}:role`;
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path, value: "MANAGER" },
    ]);
    expect(update.role).toBe("MANAGER");
  });

  it("op:replace sur extension service", () => {
    const path = `${HUMANIX_EXT}:service`;
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path, value: "Compta" },
    ]);
    expect(update.service).toBe("Compta");
  });

  it("PATCH bulk sans path : extrait les champs du value", () => {
    const update = applyScimPatch(samplePrismaUser, [
      {
        op: "replace",
        value: {
          active: false,
          displayName: "Bulk Name",
          [HUMANIX_EXT]: { role: "ADMIN" },
        },
      },
    ]);
    expect(update.isActive).toBe(false);
    expect(update.name).toBe("Bulk Name");
    expect(update.role).toBe("ADMIN");
  });

  it("ignore les paths non supportés sans crasher", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path: "x509Certificates", value: "ignored" },
      { op: "replace", path: "phoneNumbers", value: "+33..." },
    ]);
    expect(update).toEqual({});
  });

  it("traite plusieurs ops dans l'ordre (dernière gagne sur conflit)", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", path: "displayName", value: "First" },
      { op: "replace", path: "displayName", value: "Last" },
    ]);
    expect(update.name).toBe("Last");
  });

  it("op:add traité comme replace (idempotence SCIM)", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "add", path: "active", value: true },
    ]);
    expect(update.isActive).toBe(true);
  });
});

// Les formes ci-dessous sont celles des documentations publiques de Microsoft
// Entra ID et d'Okta, lues le 2026-12-01. La route entiere se teste dans
// app/scim/v2/Users/[id]/route.test.ts.
describe("parseScimBoolean", () => {
  it("lit vrai et faux, en booleen ou en chaine, sans casse", () => {
    expect(parseScimBoolean(true)).toBe(true);
    expect(parseScimBoolean(false)).toBe(false);
    expect(parseScimBoolean("True")).toBe(true);
    expect(parseScimBoolean("False")).toBe(false);
    expect(parseScimBoolean(" false ")).toBe(false);
    expect(parseScimBoolean("TRUE")).toBe(true);
  });

  it("rend null pour tout le reste, que l'appelant doit refuser", () => {
    for (const v of ["", "oui", "0", "1", 0, 1, null, undefined, {}, []]) {
      expect(parseScimBoolean(v)).toBeNull();
    }
  });
});

describe("applyScimPatch : formes des annuaires", () => {
  it('Microsoft Entra ID : "Replace" et "False" en chaine desactivent', () => {
    // Boolean("False") vaut true : lu ainsi, le compte restait actif.
    const update = applyScimPatch(samplePrismaUser, [
      { op: "Replace", path: "active", value: "False" },
    ]);
    expect(update.isActive).toBe(false);
  });

  it('Microsoft Entra ID : "True" en chaine reactive', () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "Replace", path: "active", value: "True" },
    ]);
    expect(update.isActive).toBe(true);
  });

  it("Okta : sans path, la valeur porte active", () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", value: { active: false } },
    ]);
    expect(update).toEqual({ isActive: false });
  });

  it('sans path, "False" en chaine desactive aussi', () => {
    const update = applyScimPatch(samplePrismaUser, [
      { op: "replace", value: { active: "False" } },
    ]);
    expect(update.isActive).toBe(false);
  });
});

describe("applyScimPatch : refus", () => {
  const refus = (ops: unknown[]): ScimPatchError => {
    try {
      applyScimPatch(samplePrismaUser, ops);
    } catch (e) {
      if (e instanceof ScimPatchError) return e;
      throw e;
    }
    throw new Error("aucun refus");
  };

  it.each([
    ["chaine quelconque", "oui"],
    ["nombre", 0],
    ["null", null],
    ["valeur absente", undefined],
  ])("active qui n'est ni vrai ni faux (%s) : invalidValue", (_nom, value) => {
    expect(refus([{ op: "replace", path: "active", value }]).scimType).toBe(
      "invalidValue",
    );
  });

  it("active illisible dans la forme sans path : invalidValue", () => {
    expect(refus([{ op: "replace", value: { active: "non" } }]).scimType).toBe(
      "invalidValue",
    );
  });

  it.each([
    ["sans op", { path: "active", value: false }],
    ["op qui n'est pas une chaine", { op: 1, path: "active", value: false }],
    ["op inconnue", { op: "move", path: "active", value: false }],
    ["op test", { op: "test", path: "active", value: false }],
    ["operation null", null],
    ["operation qui est une chaine", "replace"],
    ["path qui n'est pas une chaine", { op: "replace", path: 1, value: 0 }],
  ])("operation mal formee (%s) : invalidSyntax", (_nom, op) => {
    expect(refus([op]).scimType).toBe("invalidSyntax");
  });

  it("une seule operation refusee refuse tout le lot", () => {
    expect(() =>
      applyScimPatch(samplePrismaUser, [
        { op: "replace", path: "displayName", value: "Autre Nom" },
        { op: "replace", path: "active", value: "peut-etre" },
      ]),
    ).toThrow(ScimPatchError);
  });

  it("un chemin inconnu n'est pas un refus : il est ignore", () => {
    expect(
      applyScimPatch(samplePrismaUser, [
        { op: "Add", path: "name.givenName", value: "Camille" },
        { op: "Replace", path: 'emails[type eq "work"].value', value: "a@b.c" },
      ]),
    ).toEqual({});
  });
});

describe("scimToPrismaCreate : active en chaine", () => {
  it('"False" vaut false, "True" vaut true', () => {
    const base = { userName: "camille@entreprise.example" };
    expect(scimToPrismaCreate({ ...base, active: "False" })?.isActive).toBe(
      false,
    );
    expect(scimToPrismaCreate({ ...base, active: "true" })?.isActive).toBe(
      true,
    );
  });
});

// Le produit cherche un compte par son adresse EN MINUSCULES a la connexion
// (lib/auth.ts), et toutes les autres creations de compte l'enregistrent
// ainsi. Un annuaire envoie souvent "Camille.Martin@Entreprise.example" :
// enregistree telle quelle, cette personne ne pourrait pas se connecter.
describe("l'adresse est enregistree en minuscules", () => {
  it("a la creation, depuis userName ou depuis l'adresse primaire", () => {
    expect(
      scimToPrismaCreate({ userName: " Camille.Martin@Entreprise.Example " })
        ?.email,
    ).toBe("camille.martin@entreprise.example");
    expect(
      scimToPrismaCreate({
        userName: "cmartin",
        emails: [{ value: "Camille.MARTIN@Entreprise.Example", primary: true }],
      })?.email,
    ).toBe("camille.martin@entreprise.example");
  });

  it("au changement par PATCH, avec ou sans path", () => {
    expect(
      applyScimPatch(samplePrismaUser, [
        {
          op: "replace",
          path: "userName",
          value: "C.Martin@Entreprise.Example",
        },
      ]),
    ).toEqual({ email: "c.martin@entreprise.example" });
    expect(
      applyScimPatch(samplePrismaUser, [
        { op: "replace", value: { userName: "C.Martin@Entreprise.Example" } },
      ]),
    ).toEqual({ email: "c.martin@entreprise.example" });
  });

  it("le nom affiche, lui, garde sa casse", () => {
    expect(
      scimToPrismaCreate({
        userName: "A@B.Example",
        displayName: "Camille MARTIN",
      }),
    ).toMatchObject({ email: "a@b.example", name: "Camille MARTIN" });
  });
});
