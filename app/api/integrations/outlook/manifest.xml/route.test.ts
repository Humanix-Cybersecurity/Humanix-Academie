// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le manifeste du complement Outlook designe l'instance qui le sert.
//
// Le 24 decembre 2026, le manifeste du depot et le manifeste de secours
// nommaient le domaine de la vitrine, qui ne sert ni le volet ni les icones,
// et la route gardait ce domaine quand NEXT_PUBLIC_APP_URL manquait. La
// production n'y echappait que parce que la variable y est posee.
//
// Deux manifestes passent par la route : outlook-addin/manifest.xml quand il
// est sur le disque, et un manifeste de secours ecrit dans la route quand il
// n'y est pas. L'image Docker n'embarque pas ce dossier : en production,
// c'est le manifeste de secours qui est servi. Les deux sont juges ici.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disque = vi.hoisted(() => ({ sansManifeste: false }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const reel = await importOriginal<typeof import("node:fs/promises")>();
  const lire = reel.readFile as (...a: unknown[]) => Promise<unknown>;
  const readFile = (...a: unknown[]) =>
    disque.sansManifeste ? Promise.reject(new Error("ENOENT")) : lire(...a);
  return { ...reel, readFile, default: { ...reel, readFile } };
});

import { GET } from "./route";

const PRODUIT = "https://humanix-academie.fr";
const INSTANCE = "https://academie.entreprise.example";

/** Le manifeste servi, sans ses commentaires, et les adresses qu'il porte. */
async function manifeste() {
  const reponse = await GET();
  const xml = (await reponse.text()).replace(/<!--[\s\S]*?-->/g, "");
  // Les espaces de noms XML sont en http:// : ce ne sont pas des adresses.
  const adresses = [...xml.matchAll(/https:\/\/[^"<\s]+/g)].map((m) => m[0]);
  return { reponse, xml, adresses };
}

const sous = (origine: string) => (adresse: string) =>
  adresse === origine || adresse.startsWith(`${origine}/`);

afterEach(() => {
  vi.unstubAllEnvs();
  disque.sansManifeste = false;
});

describe.each([
  ["le manifeste du depot", false, 9],
  ["le manifeste de secours", true, 3],
])("%s", (_nom, sansManifeste, nombre) => {
  beforeEach(() => {
    disque.sansManifeste = sansManifeste;
  });

  it("designe l'instance nommee par NEXT_PUBLIC_APP_URL", async () => {
    // Une barre finale ne doit pas se retrouver au milieu des adresses.
    vi.stubEnv("NEXT_PUBLIC_APP_URL", `${INSTANCE}/`);
    const { adresses, xml } = await manifeste();
    expect(adresses).toHaveLength(nombre);
    expect(adresses.filter((a) => !sous(INSTANCE)(a))).toEqual([]);
    expect(xml).not.toContain("//outlook/");
    expect(xml).toContain(`"${INSTANCE}/outlook/taskpane.html"`);
  });

  it.each([
    ["absente", undefined],
    ["vide", ""],
  ])("designe le produit quand la variable est %s", async (_cas, valeur) => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", valeur);
    const { adresses, xml } = await manifeste();
    expect(adresses).toHaveLength(nombre);
    expect(adresses.filter((a) => !sous(PRODUIT)(a))).toEqual([]);
    expect(xml).toContain(`"${PRODUIT}/outlook/taskpane.html"`);
  });

  it("ne nomme jamais le domaine de la vitrine", async () => {
    for (const valeur of [undefined, "", INSTANCE]) {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", valeur);
      const { xml } = await manifeste();
      expect(xml).not.toContain("humanix-cybersecurity.fr");
    }
  });

  it("est servi comme un fichier XML a telecharger", async () => {
    const { reponse } = await manifeste();
    expect(reponse.status).toBe(200);
    expect(reponse.headers.get("content-type")).toMatch(/^application\/xml/);
    expect(reponse.headers.get("content-disposition")).toContain(
      "humanix-outlook-manifest.xml",
    );
  });
});

describe("les deux manifestes", () => {
  const lire = async (sansManifeste: boolean) => {
    disque.sansManifeste = sansManifeste;
    return (await manifeste()).xml;
  };
  const balise = (xml: string, motif: RegExp) => motif.exec(xml)?.[1];

  it("decrivent le meme complement : meme identifiant, meme volet", async () => {
    const depot = await lire(false);
    const secours = await lire(true);
    expect(depot).not.toBe(secours);
    for (const motif of [
      /<Id>([^<]+)<\/Id>/,
      /<SourceLocation DefaultValue="([^"]+)"/,
      /<Permissions>([^<]+)<\/Permissions>/,
    ]) {
      expect(balise(depot, motif), String(motif)).toBeDefined();
      expect(balise(secours, motif), String(motif)).toBe(balise(depot, motif));
    }
  });
});
