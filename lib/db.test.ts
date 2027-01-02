// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un client de base par processus, dans tous les modes.
//
// Next compile séparément les routes et les pages, chacune avec sa copie de
// lib/db.ts : sans partage, chaque copie ouvre son client et sa réserve de
// connexions. Ces tests chargent le module deux fois, comme le fait le
// serveur, avec un client factice qui compte ses constructions. Aucune base
// n'est contactée.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La mise en place commune remplace @/lib/db par une doublure qui refuse
// tout appel : ici, c'est le vrai module que l'on charge.
vi.unmock("@/lib/db");

const construits: Array<Record<string, unknown> | undefined> = [];
vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    constructor(options?: Record<string, unknown>) {
      construits.push(options);
    }
  },
}));

function oublier(): void {
  const partage = globalThis as unknown as Record<symbol, unknown>;
  delete partage[Symbol.for("humanix.prisma")];
  delete partage[Symbol.for("humanix.prisma-lecture-seule")];
  construits.length = 0;
}

beforeEach(() => {
  oublier();
  vi.resetModules();
});
afterEach(() => {
  oublier();
  vi.unstubAllEnvs();
});

describe.each(["production", "development", "test"])(
  "lib/db en mode %s",
  (mode) => {
    it("rend le même client à deux copies du module", async () => {
      vi.stubEnv("NODE_ENV", mode);

      const routes = await import("./db");
      vi.resetModules();
      const pages = await import("./db");

      expect(pages.db).toBe(routes.db);
      expect(construits).toHaveLength(1);
    });
  },
);

describe("lib/db", () => {
  it("ne journalise les requêtes qu'en développement", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await import("./db");
    expect(construits[0]).toEqual({ log: ["query", "error", "warn"] });

    oublier();
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    await import("./db");
    expect(construits[0]).toEqual({ log: ["error"] });
  });
});

describe("lib/db-readonly", () => {
  const ADRESSE = "postgresql://lecture@localhost:5432/essai";

  it("sans adresse dédiée, rend le client principal sans en ouvrir d'autre", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL_READONLY", "");

    const { db } = await import("./db");
    const { dbReadOnly } = await import("./db-readonly");

    expect(dbReadOnly).toBe(db);
    expect(construits).toHaveLength(1);
  });

  it("avec une adresse dédiée, ouvre un seul client de lecture pour deux copies", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL_READONLY", ADRESSE);

    const routes = await import("./db-readonly");
    const principal = (await import("./db")).db;
    vi.resetModules();
    const pages = await import("./db-readonly");

    expect(pages.dbReadOnly).toBe(routes.dbReadOnly);
    expect(pages.dbReadOnly).not.toBe(principal);
    // Un client principal, un client de lecture : pas un de plus par copie.
    expect(construits).toHaveLength(2);
    expect(construits.filter((o) => o?.datasourceUrl === ADRESSE)).toHaveLength(
      1,
    );
  });
});
