// SPDX-License-Identifier: AGPL-3.0-or-later
// La demo sert les memes pages que la production. Releve le 17 decembre 2026 :
// elle se declarait « index, follow », avec elle-meme pour adresse canonique.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import robots from "./app/robots";
import { config, proxy } from "./proxy";

const PAGES = [
  "/",
  "/demo",
  "/tarifs",
  "/librairie/mots-de-passe",
  "/exposition/stats", // ses metadonnees disent « index » : l'en-tete l'emporte
  "/logo-humanix-academie-512.png",
  "/audit-flash/opengraph-image",
];

const consigne = (chemin: string, host = "academie.example") =>
  proxy(
    new NextRequest(`https://${host}${chemin}`, { headers: { host } }),
  ).headers.get("x-robots-tag");

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe("indexation par les moteurs de recherche", () => {
  it.each(PAGES)("démo, %s : noindex", (chemin) => {
    vi.stubEnv("DEMO_MODE", "true");
    expect(consigne(chemin)).toBe("noindex");
  });

  it.each(["false", ""])("production, DEMO_MODE=« %s » : rien", (valeur) => {
    vi.stubEnv("DEMO_MODE", valeur);
    for (const chemin of PAGES) expect(consigne(chemin), chemin).toBeNull();
    // Le réglage décide, pas le nom : une organisation peut s'appeler ainsi.
    expect(consigne("/", "demo.academie.example")).toBeNull();
  });

  it("aucune de ces pages n'échappe au proxy", () => {
    const filtre = new RegExp(`^${config.matcher[0]}$`);
    for (const chemin of PAGES) expect(chemin).toMatch(filtre);
  });

  it("robots.txt laisse lire les pages, sinon la consigne reste invisible", () => {
    vi.stubEnv("DEMO_MODE", "true");
    const interdits = [robots().rules].flat().flatMap((r) => r.disallow ?? []);
    for (const chemin of PAGES)
      expect(
        interdits.filter((d) => chemin.startsWith(d)),
        chemin,
      ).toEqual([]);
  });
});
