// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le choix par defaut d'une liste se declare sur <select>, jamais sur
// <option>.
//
// Le 24 decembre 2026, sur /admin/api-keys, l'option « Expire dans 90 jours »
// du formulaire de creation portait `selected`. React le signale dans la
// console (« Use the `defaultValue` or `value` props on <select> instead of
// setting `selected` on <option>. »), et ce n'est pas qu'un avertissement.
// Quand la page est construite par le navigateur (arrivee par un lien, sans
// rechargement), React pose la propriete `selected` de l'option, pas son
// choix par defaut : la liste affiche bien 90 jours, mais la remise a zero
// qui suit chaque envoi du formulaire la ramene a sa premiere option, « Sans
// expiration ». Avec `defaultValue` sur <select>, React declare le choix par
// defaut et la remise a zero y revient.
//
// Ce test lit l'arbre du code sans rien executer : aucune <option> de app/,
// components/ ou lib/ ne porte l'attribut `selected`, quelle que soit sa
// valeur et quelle que soit la ligne ou il est ecrit. Limite connue : un
// attribut etale (`{...props}`) n'est pas lu.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RACINE = process.cwd();
const DOSSIERS = ["app", "components", "lib"];

function* fichiers(dossier: string): Generator<string> {
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules" || nom.startsWith(".")) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) yield* fichiers(chemin);
    else if (/\.[jt]sx$/.test(nom) && !/\.test\.[jt]sx$/.test(nom))
      yield chemin;
  }
}

/** Les <option> d'un source : leur nombre, et ou `selected` y est ecrit. */
function options(chemin: string, texte: string) {
  const source = ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let vues = 0;
  const fautives: string[] = [];
  const visiter = (noeud: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(noeud) || ts.isJsxSelfClosingElement(noeud)) &&
      noeud.tagName.getText(source) === "option"
    ) {
      vues++;
      for (const attribut of noeud.attributes.properties) {
        if (
          ts.isJsxAttribute(attribut) &&
          attribut.name.getText(source) === "selected"
        ) {
          const { line } = source.getLineAndCharacterOfPosition(
            attribut.getStart(source),
          );
          fautives.push(`${chemin}:${line + 1}`);
        }
      }
    }
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return { vues, fautives };
}

describe("le detecteur", () => {
  it("voit selected sur une option, nu ou avec une valeur, sur une ligne ou plusieurs", () => {
    const { vues, fautives } = options(
      "essai.tsx",
      [
        "export const Liste = ({ duree }: { duree: number }) => (",
        '  <select name="duree">',
        '    <option value="0">Sans expiration</option>',
        '    <option value="90" selected>',
        "      Expire dans 90 jours",
        "    </option>",
        "    <option",
        '      value="365"',
        "      selected={true}",
        "    >",
        "      Expire dans 1 an",
        "    </option>",
        '    <option value="30" selected={duree === 30} />',
        "  </select>",
        ");",
      ].join("\n"),
    );
    expect(vues).toBe(4);
    expect(fautives).toEqual(["essai.tsx:4", "essai.tsx:9", "essai.tsx:13"]);
  });

  it("ne retient ni un composant, ni un autre element, ni un commentaire, ni une chaine", () => {
    const { vues, fautives } = options(
      "essai.tsx",
      [
        "export const Autres = () => (",
        "  <div>",
        "    <Option selected />",
        "    <Choix selected={true} />",
        '    <li role="option" aria-selected="true">',
        "      ligne",
        "    </li>",
        "    {/* <option selected>en commentaire</option> */}",
        '    <p>{"<option selected>"}</p>',
        '    <select defaultValue="90">',
        '      <option value="90">Expire dans 90 jours</option>',
        "    </select>",
        "  </div>",
        ");",
      ].join("\n"),
    );
    expect(vues).toBe(1);
    expect(fautives).toEqual([]);
  });
});

describe("le choix par defaut d'une liste", () => {
  const lus = DOSSIERS.flatMap((dossier) => [
    ...fichiers(join(RACINE, dossier)),
  ]).map((absolu) =>
    options(relative(RACINE, absolu), readFileSync(absolu, "utf8")),
  );

  it("le parcours lit bien les listes du depot", () => {
    expect(lus.length).toBeGreaterThan(400);
    expect(lus.reduce((total, lu) => total + lu.vues, 0)).toBeGreaterThan(50);
  });

  it("se declare par defaultValue sur <select> : aucune option ne porte selected", () => {
    expect(lus.flatMap((lu) => lu.fautives)).toEqual([]);
  });
});
