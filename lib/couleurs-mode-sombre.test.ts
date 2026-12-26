// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un texte ecrit dans la couleur primaire reste lisible en mode sombre.
//
// Le 24 decembre 2026, les titres de /securite/rapport-audit s'affichaient en
// bleu marine sur le fond sombre : un contraste de 1,7 pour 1, illisible. La
// classe text-primary-500 y etait ecrite seule. app/globals.css lui prevoit
// bien une couleur de remplacement (.dark .text-primary-500), mais cette regle
// vit dans la couche components, et la classe utilitaire de Tailwind, dans la
// couche utilities, passe apres elle quelle que soit la specificite : le
// remplacement ne s'applique pas. Rien ne le signalait : la page compile, et
// elle s'affiche tres bien en mode clair.
//
// La regle, lue dans le code source des pages du Trust Center : un texte dans
// la couleur primaire dit lui-meme sa couleur de mode sombre (dark:text-*),
// sauf sur un fond qui reste clair dans les deux modes (bg-white sans
// dark:bg-*).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RACINE = process.cwd();

/** Les dossiers relus : les pages publiques du Trust Center. */
const DOSSIERS = ["app/securite"];

function* fichiers(dossier: string): Generator<string> {
  for (const nom of readdirSync(join(RACINE, dossier))) {
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) yield* fichiers(chemin);
    else if (/\.tsx$/.test(nom) && !/\.test\.tsx$/.test(nom)) yield chemin;
  }
}

const PAGES = DOSSIERS.flatMap((d) => [...fichiers(d)]).sort();

/** Texte dans la couleur primaire, de la nuance 500 a la plus foncee. */
const PRIMAIRE = /^text-primary-(?:[5-9]00|950)(?:\/\d+)?$/;

/**
 * Les classes d'une liste qui laisseraient un texte sombre sur fond sombre.
 * Une variante d'etat (hover:, focus:) ne compte pas : elle ne dit rien de la
 * couleur au repos.
 */
function sansVarianteSombre(classes: string): string[] {
  const mots = classes.split(/\s+/).filter(Boolean);
  const primaires = mots.filter((m) => PRIMAIRE.test(m));
  if (primaires.length === 0) return [];
  if (mots.some((m) => m.startsWith("dark:text-"))) return [];
  const fondClair =
    mots.includes("bg-white") && !mots.some((m) => m.startsWith("dark:bg-"));
  return fondClair ? [] : primaires;
}

/** Les chaines d'un fichier, chacune lue comme une liste de classes. */
function chaines(chemin: string): { ligne: number; classes: string }[] {
  const texte = readFileSync(join(RACINE, chemin), "utf8");
  const source = ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const trouvees: { ligne: number; classes: string }[] = [];
  const note = (noeud: ts.Node, classes: string) =>
    trouvees.push({
      ligne: source.getLineAndCharacterOfPosition(noeud.getStart()).line + 1,
      classes,
    });
  const visite = (noeud: ts.Node): void => {
    if (ts.isTemplateExpression(noeud)) {
      // `a ${x} b` : les morceaux ecrits forment une seule liste.
      note(
        noeud,
        [
          noeud.head.text,
          ...noeud.templateSpans.map((s) => s.literal.text),
        ].join(" "),
      );
      for (const s of noeud.templateSpans) visite(s.expression);
      return;
    }
    if (ts.isStringLiteralLike(noeud)) note(noeud, noeud.text);
    ts.forEachChild(noeud, visite);
  };
  visite(source);
  return trouvees;
}

describe("couleur primaire et mode sombre", () => {
  it("le controle reconnait un texte qui resterait sombre sur fond sombre", () => {
    expect(
      sansVarianteSombre("text-2xl font-bold text-primary-500 mb-3"),
    ).toEqual(["text-primary-500"]);
    expect(sansVarianteSombre("font-bold text-primary-700/80")).toEqual([
      "text-primary-700/80",
    ]);
    // Un fond blanc qui s'assombrit ne protege plus le texte.
    expect(
      sansVarianteSombre("bg-white dark:bg-slate-800 text-primary-500"),
    ).toEqual(["text-primary-500"]);

    // Ce qui reste lisible.
    expect(sansVarianteSombre("text-primary-500 dark:text-accent-300")).toEqual(
      [],
    );
    expect(sansVarianteSombre("bg-white text-primary-500 font-bold")).toEqual(
      [],
    );
    expect(sansVarianteSombre("text-gray-700 hover:text-primary-500")).toEqual(
      [],
    );
    expect(sansVarianteSombre("bg-primary-500 text-white")).toEqual([]);
    expect(sansVarianteSombre("text-primary-50")).toEqual([]);
  });

  it("les pages du Trust Center sont bien relues", () => {
    expect(PAGES).toContain("app/securite/page.tsx");
    expect(PAGES).toContain("app/securite/rapport-audit/page.tsx");
    const primaires = PAGES.flatMap((f) =>
      chaines(f).filter(({ classes }) =>
        classes.split(/\s+/).some((m) => PRIMAIRE.test(m)),
      ),
    );
    // Sans texte dans la couleur primaire, la regle ne verifierait rien.
    expect(primaires.length).toBeGreaterThan(0);
  });

  it("un texte dans la couleur primaire dit sa couleur de mode sombre", () => {
    const manques = PAGES.flatMap((f) =>
      chaines(f).flatMap(({ ligne, classes }) =>
        sansVarianteSombre(classes).map((c) => `${f}:${ligne} ${c}`),
      ),
    );
    expect(
      manques,
      "ecrire la variante dark:text-* a cote de la classe : dark:text-accent-300 pour un titre pose sur une carte, comme ses voisins",
    ).toEqual([]);
  });
});
