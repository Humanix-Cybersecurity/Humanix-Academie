// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";
import { estInstanceDemo, lienDemo } from "./lien-demo";

const hote = vi.hoisted(() => ({ valeur: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: hote.valeur }),
}));

beforeEach(() => {
  vi.unstubAllEnvs();
  hote.valeur = "humanix-academie.fr";
});

describe("lienDemo", () => {
  it("sur l'instance de demo : la page locale", () => {
    expect(lienDemo(true, "https://ailleurs.example")).toEqual({
      href: "/demo",
      externe: false,
    });
  });

  it("ailleurs : l'adresse publique de la demo, en lien sortant", () => {
    expect(lienDemo(false, "https://demo.humanix.example")).toEqual({
      href: "https://demo.humanix.example",
      externe: true,
    });
  });

  it("adresse vide : pas de demo, plutot qu'un lien vers une page 404", () => {
    expect(lienDemo(false, "")).toBeNull();
  });
});

describe("estInstanceDemo", () => {
  it("par la variable d'environnement", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    expect(await estInstanceDemo()).toBe(true);
  });

  it("par le nom d'hote, si la variable a ete oubliee", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    hote.valeur = "demo.humanix-academie.fr";
    expect(await estInstanceDemo()).toBe(true);
  });

  it("la production n'est pas une demo", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect(await estInstanceDemo()).toBe(false);
  });
});
