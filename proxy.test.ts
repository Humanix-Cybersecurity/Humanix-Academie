// SPDX-License-Identifier: AGPL-3.0-or-later
// La demo sert les memes pages que la production. Releve le 17 decembre 2026 :
// elle se declarait « index, follow », avec elle-meme pour adresse canonique.
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import robots from "./app/robots";
import { consigneRobotsParDefaut } from "./lib/demo-mode/consigne-robots";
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

  // Relevé le 30 décembre 2026 : sous l'en-tête « noindex », les pages de la
  // démo écrivaient encore « index, follow » dans leur balise.
  it("démo : la balise des pages dit le même mot que l'en-tête", () => {
    vi.stubEnv("DEMO_MODE", "true");
    expect(consigneRobotsParDefaut()).toEqual({ index: false });
    expect(consigne("/tarifs")).toBe("noindex");
  });

  it.each(["false", ""])(
    "production, DEMO_MODE=« %s » : la balise dit « index, follow »",
    (valeur) => {
      vi.stubEnv("DEMO_MODE", valeur);
      expect(consigneRobotsParDefaut()).toEqual({
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
          "max-snippet": -1,
          "max-image-preview": "large",
          "max-video-preview": -1,
        },
      });
    },
  );

  it("la mise en page racine prend sa consigne là, sans la réécrire", () => {
    const racine = readFileSync(
      new URL("./app/layout.tsx", import.meta.url),
      "utf8",
    );
    expect(racine).toContain("robots: consigneRobotsParDefaut(),");
    expect(racine.match(/^\s*robots:/gm)).toHaveLength(1);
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
