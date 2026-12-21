// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une route qui diffuse un flux repond elle-meme a HEAD.
//
// Quand une route exporte GET sans HEAD, Next repond a HEAD en appelant GET,
// puis ecarte le corps : un producteur (minuteur, boucle, fichier ouvert)
// demarre pour une requete qui ne lira rien. L'export HEAD repond sans le
// demarrer.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const RACINE = process.cwd();

/** Tous les fichiers de route sous un dossier. */
function fichiersDeRoute(dossier: string, trouves: string[] = []): string[] {
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) fichiersDeRoute(chemin, trouves);
    else if (/^route\.tsx?$/.test(entree.name)) trouves.push(chemin);
  }
  return trouves;
}

/** Le code sans ses commentaires : un commentaire qui cite un flux n'en est pas un. */
const sansCommentaires = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** La route exporte-t-elle cette methode ? */
const exporte = (source: string, methode: string) =>
  new RegExp(
    `^export (?:async )?function ${methode}\\b|^export const ${methode}\\b`,
    "m",
  ).test(sansCommentaires(source));

/**
 * Ce qui fait d'un corps de reponse un flux : un producteur qui continue tant
 * qu'on ne l'arrete pas (minuteur, boucle, fichier ouvert).
 */
const FLUX =
  /new ReadableStream\b|new TransformStream\b|Readable\.(?:toWeb|from)\(|createReadStream\(|\.pipeThrough\(|renderToStream\(|text\/event-stream/;

/** Une route concernee : elle repond a GET par un flux. */
const diffuseUnFlux = (source: string) =>
  exporte(source, "GET") && FLUX.test(sansCommentaires(source));

const routes = fichiersDeRoute(join(RACINE, "app"))
  .map((chemin) => ({
    chemin: relative(RACINE, chemin),
    source: readFileSync(chemin, "utf8"),
  }))
  .sort((a, b) => a.chemin.localeCompare(b.chemin));

const aFlux = routes.filter((r) => diffuseUnFlux(r.source));

describe("le controle reconnait une route a flux", () => {
  const SSE = `
export async function GET() {
  const stream = new ReadableStream({ start() {} });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
}`;

  it("une route GET qui rend un ReadableStream est concernee", () => {
    expect(diffuseUnFlux(SSE)).toBe(true);
    expect(exporte(SSE, "HEAD")).toBe(false);
  });

  it("un fichier servi par createReadStream est concerne", () => {
    expect(
      diffuseUnFlux(
        `export async function GET() {\n  return new Response(Readable.toWeb(createReadStream(p)));\n}`,
      ),
    ).toBe(true);
  });

  it("l'export HEAD est vu, sous ses deux formes", () => {
    expect(exporte(`${SSE}\nexport async function HEAD() {}`, "HEAD")).toBe(
      true,
    );
    expect(exporte(`${SSE}\nexport const HEAD = () => {};`, "HEAD")).toBe(true);
  });

  it("un export HEAD mis en commentaire ne compte pas", () => {
    expect(exporte(`${SSE}\n// export async function HEAD() {}`, "HEAD")).toBe(
      false,
    );
  });

  it("une route POST seule n'est pas concernee : Next ne lui invente pas de HEAD", () => {
    expect(
      diffuseUnFlux(
        `export async function POST() {\n  return new Response(new ReadableStream({}));\n}`,
      ),
    ).toBe(false);
  });

  it("un commentaire qui parle d'un flux ne suffit pas", () => {
    expect(
      diffuseUnFlux(
        `// on evite text/event-stream ici\nexport async function GET() {\n  return Response.json({});\n}`,
      ),
    ).toBe(false);
  });
});

describe("les routes a flux de l'application", () => {
  it("temoin : les trois routes connues sont bien reconnues", () => {
    expect(aFlux.map((r) => r.chemin)).toEqual(
      expect.arrayContaining([
        "app/api/admin/ciso-sync/[runId]/stream/route.ts",
        "app/api/admin/live-events/route.ts",
        "app/api/tts/[hash]/route.ts",
      ]),
    );
  });

  it.each(aFlux.map((r) => [r.chemin, r.source]))(
    "%s repond elle-meme a HEAD",
    (_chemin, source) => {
      expect(exporte(source, "HEAD")).toBe(true);
    },
  );
});
