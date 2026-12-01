// Ce que le guide et les pages publiques annoncent, le connecteur doit
// l'exposer.
//
// En decembre 2026, le guide, trois pages du site et le manifeste annoncaient
// six outils en service, et l'exemple du manifeste appelait deux outils dont
// la route n'existait pas. Ce test lit ces textes et les compare a TOOLS.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOOLS } from "./tools.js";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const DEPOT = path.resolve(SRC, "..", "..", "..");
const GUIDE = path.join(SRC, "..", "README.md");
const NOMS = TOOLS.map((t) => t.name);

function fichiers(dossier: string, extensions: string[]): string[] {
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin, extensions);
    const estTest = /\.test\.tsx?$/.test(nom);
    return !estTest && extensions.some((e) => nom.endsWith(e)) ? [chemin] : [];
  });
}

// Le guide, le README du depot, la documentation et les pages du site.
const TEXTES = [
  GUIDE,
  path.join(DEPOT, "README.md"),
  ...fichiers(path.join(DEPOT, "docs"), [".md"]),
  ...fichiers(path.join(DEPOT, "app"), [".ts", ".tsx"]),
].filter((f) => existsSync(f));

const relatif = (f: string) => path.relative(DEPOT, f);

const NOMBRES: Record<string, number> = {
  un: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
};

describe("textes lus", () => {
  it("couvre le guide et les pages qui parlent du connecteur", () => {
    // Si ces fichiers manquent ou changent de place, les tests qui suivent
    // ne liraient plus rien : il faut que cela se voie.
    const lus = TEXTES.map(relatif);
    for (const attendu of [
      "connectors/mcp-server/README.md",
      "app/integrations/page.tsx",
      "app/integrations/ciso-assistant/page.tsx",
      "app/manifeste/page.tsx",
    ]) {
      expect(lus).toContain(attendu);
    }
  });
});

describe("guide du connecteur", () => {
  it("son tableau liste les outils exposes, ni plus ni moins", () => {
    const guide = readFileSync(GUIDE, "utf8");
    const lignes = [...guide.matchAll(/^\| `(humanix_[a-z0-9_]+)`/gm)].map(
      (m) => m[1],
    );
    expect(lignes).toEqual(NOMS);
  });
});

describe("annonces publiques", () => {
  it("aucun appel cite ne vise un outil ou un argument inconnu", () => {
    // Forme lue : humanix_outil(argument="valeur", ...), telle que le guide
    // et le manifeste la montrent.
    const fautes: string[] = [];
    let cites = 0;
    for (const f of TEXTES) {
      for (const m of readFileSync(f, "utf8").matchAll(
        /\b(humanix_[a-z0-9_]+)\(([^)]*)\)/g,
      )) {
        cites += 1;
        const outil = TOOLS.find((t) => t.name === m[1]);
        if (!outil) {
          fautes.push(`${relatif(f)} : ${m[1]} n'est pas un outil`);
          continue;
        }
        const declares = Object.keys(outil.inputSchema.properties);
        for (const a of m[2].matchAll(/([A-Za-z_]+)\s*=/g)) {
          if (!declares.includes(a[1])) {
            fautes.push(
              `${relatif(f)} : ${m[1]} ne prend pas d'argument "${a[1]}"`,
            );
          }
        }
      }
    }
    // Le guide et le manifeste en montrent chacun au moins un.
    expect(cites).toBeGreaterThanOrEqual(2);
    expect(fautes).toEqual([]);
  });

  it("le nombre d'outils annonce est celui du connecteur", () => {
    const annonces: { fichier: string; texte: string; nombre: number }[] = [];
    const motif = new RegExp(
      `(?<![\\p{L}\\d])(\\d+|${Object.keys(NOMBRES).join("|")})\\s+(?:outils|tools)\\s+(?:read-only|en\\s+lecture\\s+seule|expos[eé]s)`,
      "giu",
    );
    for (const f of TEXTES) {
      for (const m of readFileSync(f, "utf8").matchAll(motif)) {
        const mot = m[1].toLowerCase();
        annonces.push({
          fichier: relatif(f),
          texte: m[0].replace(/\s+/g, " "),
          nombre: NOMBRES[mot] ?? Number(mot),
        });
      }
    }
    // Le guide et deux pages du site donnent ce nombre.
    expect(annonces.length).toBeGreaterThanOrEqual(3);
    expect(annonces.filter((a) => a.nombre !== TOOLS.length)).toEqual([]);
  });
});
