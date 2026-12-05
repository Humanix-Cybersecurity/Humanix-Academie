// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les paquets systeme de l'image se rafraichissent sur une date ecrite.
//
// L'image de base est epinglee par son empreinte, et le cache de couches garde
// le resultat d'un `apk add` tant que ni cette empreinte ni la ligne ne
// changent. Le 2026-12-02, l'image publiee portait OpenSSL 3.5.9-r1 alors
// qu'Alpine servait la 3.5.10-r0, qui corrige deux avis, depuis la veille :
// l'etape sortait du cache. La date PAQUETS_SYSTEME, lue par chaque etape,
// est ce qui la fait refaire.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dockerfile = readFileSync(join(process.cwd(), "Dockerfile"), "utf8");

/** Les stages du Dockerfile : de chaque FROM au suivant. */
const stages = dockerfile
  .split(/\n(?=FROM )/)
  .filter((bloc) => bloc.startsWith("FROM "));
const avantLePremierFrom = dockerfile.slice(0, dockerfile.indexOf("\nFROM "));

/** Une ligne qui lance apk : pas un commentaire qui en parle. */
const lanceApk = (ligne: string) =>
  !ligne.trimStart().startsWith("#") && /\bapk (add|upgrade)\b/.test(ligne);

describe("la date de rafraichissement des paquets systeme", () => {
  it("est declaree une seule fois, avant le premier stage", () => {
    expect(avantLePremierFrom).toMatch(
      /^ARG PAQUETS_SYSTEME=\d{4}-\d{2}-\d{2}$/m,
    );
    expect(dockerfile.match(/^ARG PAQUETS_SYSTEME=/gm)).toHaveLength(1);
  });

  it("le Dockerfile a bien ses trois stages", () => {
    expect(stages.map((s) => /^FROM \S+ AS (\w+)/.exec(s)?.[1])).toEqual([
      "deps",
      "builder",
      "runner",
    ]);
  });

  it.each(stages.map((s) => [/ AS (\w+)/.exec(s)![1], s]))(
    "le stage %s la lit avant d'installer, et l'emploie dans l'etape",
    (_nom, stage) => {
      const lignes = stage.split("\n");
      const arg = lignes.indexOf("ARG PAQUETS_SYSTEME");
      const apk = lignes.findIndex(lanceApk);
      // La date est citee dans l'etape, avant le premier appel a apk.
      expect(arg, "ARG PAQUETS_SYSTEME absent du stage").toBeGreaterThan(0);
      expect(apk, "aucune etape apk dans le stage").toBeGreaterThan(arg);
      // Une etape qui ne cite pas la date ne serait pas refaite avec elle.
      const etape = lignes.slice(arg + 1, apk + 1).join("\n");
      expect(etape).toMatch(/^RUN /);
      expect(etape).toContain("${PAQUETS_SYSTEME}");
    },
  );

  it("aucune etape apk n'echappe a la date", () => {
    // Deux lignes apk par stage : la mise a jour, puis l'installation.
    expect(dockerfile.split("\n").filter(lanceApk)).toHaveLength(
      stages.length * 2,
    );
  });
});

describe("ce que l'etape fait", () => {
  it.each(stages.map((s) => [/ AS (\w+)/.exec(s)![1], s]))(
    "le stage %s met a jour tous les paquets de l'image de base, puis installe les notres",
    (_nom, stage) => {
      const lignes = stage.split("\n");
      const arg = lignes.indexOf("ARG PAQUETS_SYSTEME");
      const fin = lignes.findIndex((l, n) => n > arg && !l.endsWith("\\"));
      const etape = lignes.slice(arg + 1, fin + 1).join("\n");
      // Mettre a jour seulement les paquets nommes laissait les autres a la
      // version de l'image de base : BusyBox est reste vulnerable ainsi.
      expect(etape).toMatch(/apk upgrade --no-cache/);
      expect(etape).toMatch(/apk add --no-cache libc6-compat openssl/);
      expect(etape.indexOf("apk upgrade")).toBeLessThan(
        etape.indexOf("apk add"),
      );
    },
  );
});
