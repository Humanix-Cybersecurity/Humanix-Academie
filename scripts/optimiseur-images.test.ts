// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'optimiseur d'images ne lit que nos images statiques.
//
// `/_next/image?url=...` va lire l'adresse qu'on lui donne. Sans
// `images.localPatterns`, toute adresse du site est une source acceptee ; nos
// composants ne lui confient que les logos de public/, il n'a rien d'autre a
// lire.
//
// Les motifs sont lus dans next.config.mjs et compares par la fonction que
// l'optimiseur emploie lui-meme.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { hasLocalMatch } from "next/dist/shared/lib/match-local-pattern";
import { beforeAll, describe, expect, it } from "vitest";

const RACINE = process.cwd();

type Motif = { pathname?: string; search?: string };
let motifs: Motif[] | undefined;

beforeAll(async () => {
  // Adresse calculee : la configuration est un module .mjs, hors du typage.
  const adresse = pathToFileURL(join(RACINE, "next.config.mjs")).href;
  const config = (await import(/* @vite-ignore */ adresse)).default;
  motifs = config.images?.localPatterns;
});

/** Fichiers de composants et de pages, tests exclus. */
function sources(dossier: string, trouves: string[] = []): string[] {
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) sources(chemin, trouves);
    else if (/\.tsx?$/.test(entree.name) && !/\.test\.tsx?$/.test(entree.name))
      trouves.push(chemin);
  }
  return trouves;
}

/** Une image du site citee en toutes lettres : "/quelque-chose.png". */
const IMAGE_LOCALE =
  /["'`](\/[^"'`\s?#]+\.(?:png|jpe?g|webp|avif|gif|svg))["'`]/g;

/**
 * Les images citees par les fichiers qui emploient next/image. Approximation
 * voulue : on ne suit pas les variables, donc toute image locale citee dans un
 * tel fichier compte, meme si elle ne sert qu'a un lien.
 */
const confiees = ["app", "components"]
  .flatMap((d) => sources(join(RACINE, d)))
  .map((chemin) => ({ chemin, source: readFileSync(chemin, "utf8") }))
  .filter(({ source }) => /from ["']next\/image["']/.test(source))
  .flatMap(({ chemin, source }) =>
    [...source.matchAll(IMAGE_LOCALE)].map(
      (m) => [m[1], relative(RACINE, chemin)] as [string, string],
    ),
  )
  .filter(
    ([image, fichier], i, tous) =>
      tous.findIndex(([a, b]) => a === image && b === fichier) === i,
  );

describe("ce que l'optimiseur accepte de lire", () => {
  it("des motifs sont declares : sans eux, toute adresse du site passe", () => {
    expect(hasLocalMatch(undefined, "/api/branding/t1/logo")).toBe(true);
    expect(motifs?.length).toBeGreaterThan(0);
  });

  it.each([
    "/api/branding/t1/logo",
    "/api/branding/t1/favicon",
    `/api/tts/${"a".repeat(64)}`,
    "/api/me/certificate",
    "/api/admin/quishing/poster/c1",
    "/api/health",
    "/opengraph-image",
    "/apprendre",
    "/",
  ])("%s n'est pas une source acceptee", (adresse) => {
    expect(hasLocalMatch(motifs, adresse)).toBe(false);
  });

  it("une image acceptee ne l'est plus avec des parametres", () => {
    expect(hasLocalMatch(motifs, "/logo-humanix-academie-192.png")).toBe(true);
    expect(hasLocalMatch(motifs, "/logo-humanix-academie-192.png?v=2")).toBe(
      false,
    );
  });

  it("le joker ne descend pas dans un sous-dossier", () => {
    expect(hasLocalMatch(motifs, "/logo-humanix-x/api/branding.png")).toBe(
      false,
    );
  });
});

describe("les images confiees a next/image", () => {
  it("temoin : la lecture des composants en trouve", () => {
    expect(confiees.map(([image]) => image)).toContain(
      "/logo-humanix-academie-192.png",
    );
  });

  it.each(confiees)(
    "%s (cite par %s) existe dans public/ et entre dans les motifs",
    (image) => {
      expect(existsSync(join(RACINE, "public", image))).toBe(true);
      // En cas d'echec : ajouter un motif dans next.config.mjs, ou rendre
      // l'image par une balise img si elle n'a pas a etre optimisee.
      expect(hasLocalMatch(motifs, image)).toBe(true);
    },
  );
});
