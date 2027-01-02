// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un texte ecrit dans la couleur primaire reste lisible en mode sombre.
//
// Le 24 decembre 2026, les titres de /securite/rapport-audit s'affichaient en
// bleu marine sur le fond sombre : un contraste de 1,7 pour 1, illisible. La
// classe text-primary-500 y etait ecrite seule, et la couleur de remplacement
// que app/globals.css lui prevoit ne s'appliquait plus.
//
// Ce bloc de remplacement joue de nouveau, et lib/couleurs-remplacement.test.ts
// le garde : en mode sombre, text-primary-500 ecrite seule prend le turquoise
// clair, et bg-white la surface sombre d'une carte. Un titre n'a donc plus a
// redire sa couleur.
//
// Ce qui echappe au bloc, et que ce test garde dans tous les ecrans :
//
//   - il ne remplace qu'une classe exacte. Une autre nuance (text-primary-600
//     a 950), une opacite (text-primary-500/80) ou une variante qu'il ne
//     prevoit pas (hover:text-primary-600, group-hover:text-primary-500)
//     restent marine sur un fond devenu sombre ;
//   - il ne sait rien du fond. Sur celui que l'element garde blanc dans les
//     deux modes (bg-white dark:bg-white), il remplace quand meme, et le
//     turquoise clair ne se lit pas.
//
// La regle : dans ces deux cas, la classe porte sa jumelle `dark:` dans la
// meme liste (dark:text-* au repos, dark:hover:text-* au survol). La jumelle
// pese une classe de plus que la classe et que son remplacement : elle
// l'emporte.
//
// Les classes remplacees sont lues dans la feuille : si le bloc en gagne ou
// en perd une, la regle suit.
//
// Limite : le test lit les classes d'un element, une chaine a la fois. La
// jumelle s'ecrit donc dans la meme chaine que la classe. Et il ne voit ni le
// fond pose sur un parent, ni un fond clair que le bloc ne remplace pas
// (bg-amber-50) : ceux-la se regardent a l'ecran.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RACINE = process.cwd();

/** Les dossiers relus : les ecrans, et les tables de classes qu'ils lisent. */
const DOSSIERS = ["app", "components", "lib"];

function* fichiers(dossier: string): Generator<string> {
  for (const nom of readdirSync(join(RACINE, dossier))) {
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) yield* fichiers(chemin);
    else if (/\.tsx?$/.test(nom) && !/\.(?:test|d)\.tsx?$/.test(nom))
      yield chemin;
  }
}

const SOURCES = DOSSIERS.flatMap((d) => [...fichiers(d)]).sort();

/**
 * Les classes de texte que la feuille remplace en mode sombre : la classe
 * seule (text-primary-500) ou sous son survol (hover:text-primary-500).
 */
const REMPLACEES = new Set<string>();
postcss
  .parse(readFileSync(join(RACINE, "app/globals.css"), "utf8"))
  .walkRules((regle) => {
    for (const selecteur of regle.selectors) {
      const lu =
        /^:where\(\.dark\) \.(?:(text-[a-z]+-\d{2,3})|hover\\:(text-[a-z]+-\d{2,3}):hover)$/.exec(
          selecteur.replace(/\s+/g, " ").trim(),
        );
      if (lu) REMPLACEES.add(lu[1] ?? `hover:${lu[2]}`);
    }
  });

/** Texte dans la couleur primaire, de la nuance 500 a la plus foncee. */
const PRIMAIRE = /^text-primary-(?:[5-9]00|950)(?:\/\d+)?$/;

type Classe = { mot: string; variantes: string[]; utilitaire: string };

/** `dark:hover:text-x` : deux variantes, et l'utilitaire text-x. */
function decoupe(mot: string): Classe {
  // Les deux-points entre crochets ne separent rien : [&:hover]:text-x.
  const variantes = mot.split(/:(?![^[\]]*\])/);
  const utilitaire = variantes.pop() ?? "";
  return { mot, variantes, utilitaire };
}

/** Une classe de texte primaire qui vaut dans les deux modes. */
const primaire = (c: Classe) =>
  PRIMAIRE.test(c.utilitaire) && !c.variantes.includes("dark");

/**
 * Les classes d'une liste qui devraient porter leur jumelle `dark:` et ne
 * l'ont pas.
 */
function sansJumelle(
  classes: string,
  remplacees: ReadonlySet<string> = REMPLACEES,
): string[] {
  const liste = classes.split(/\s+/).filter(Boolean).map(decoupe);
  const fondGardeBlanc = liste.some((c) => c.mot === "dark:bg-white");
  // Les memes variantes, `dark` en plus, dans un ordre ou dans l'autre.
  const cle = (variantes: string[]) => [...variantes].sort().join(":");
  return liste
    .filter(primaire)
    .filter((c) => {
      const attendue = cle([...c.variantes, "dark"]);
      const jumelle = liste.some(
        (a) =>
          a.utilitaire.startsWith("text-") && cle(a.variantes) === attendue,
      );
      // Sur un fond garde blanc, c'est la classe remplacee qui devient
      // illisible (turquoise clair sur blanc) ; partout ailleurs, c'est celle
      // qui ne l'est pas (marine sur sombre).
      return !jumelle && remplacees.has(c.mot) === fondGardeBlanc;
    })
    .map((c) => c.mot);
}

/** Les chaines d'un fichier, chacune lue comme une liste de classes. */
function chaines(chemin: string): { ligne: number; classes: string }[] {
  const texte = readFileSync(join(RACINE, chemin), "utf8");
  const source = ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    chemin.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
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

/** Chaque liste de classes qui porte un texte primaire, avec son lieu. */
const TEXTES_PRIMAIRES = SOURCES.flatMap((f) =>
  chaines(f)
    .filter(({ classes }) =>
      classes.split(/\s+/).some((mot) => primaire(decoupe(mot))),
    )
    .map(({ ligne, classes }) => ({ lieu: `${f}:${ligne}`, classes })),
);

describe("couleur primaire et mode sombre", () => {
  // Ce que la feuille remplace aujourd'hui, et que les cas d'essai supposent.
  const BLOC = new Set(["text-primary-500", "hover:text-primary-500"]);

  it("la feuille remplace text-primary-500, seule et au survol", () => {
    // Sans ces remplacements, chaque titre ecrit sans jumelle redeviendrait
    // marine sur fond sombre : la regle les reclamerait tous.
    expect([...REMPLACEES]).toEqual(expect.arrayContaining([...BLOC]));
  });

  it("le controle reconnait une classe a qui il manque sa jumelle", () => {
    const manque = (classes: string) => sansJumelle(classes, BLOC);

    // Ce que le bloc ne remplace pas reste marine sur fond sombre : une autre
    // nuance, une opacite, une variante qu'il ne prevoit pas.
    expect(manque("text-xs font-bold text-primary-600 mb-3")).toEqual([
      "text-primary-600",
    ]);
    expect(manque("font-bold text-primary-700/80")).toEqual([
      "text-primary-700/80",
    ]);
    expect(manque("text-primary-500/80")).toEqual(["text-primary-500/80"]);
    expect(manque("text-gray-700 hover:text-primary-600")).toEqual([
      "hover:text-primary-600",
    ]);
    expect(manque("text-gray-500 group-hover:text-primary-500")).toEqual([
      "group-hover:text-primary-500",
    ]);
    expect(manque("aria-[current=page]:text-primary-500")).toEqual([
      "aria-[current=page]:text-primary-500",
    ]);
    // Un fond blanc devient sombre lui aussi : il ne protege pas le texte.
    expect(manque("bg-white text-primary-600")).toEqual(["text-primary-600"]);
    // La jumelle du repos ne dit rien du survol, ni l'inverse : a poids
    // egal, seule la place dans la feuille deciderait entre les deux.
    expect(
      manque("text-primary-600 hover:text-primary-700 dark:text-accent-300"),
    ).toEqual(["hover:text-primary-700"]);
    expect(manque("text-primary-600 dark:hover:text-accent-300")).toEqual([
      "text-primary-600",
    ]);
    // Sur un fond garde blanc, ce que le bloc remplace deviendrait turquoise.
    expect(manque("bg-white dark:bg-white text-primary-500")).toEqual([
      "text-primary-500",
    ]);
    expect(
      manque("bg-white dark:bg-white text-gray-900 hover:text-primary-500"),
    ).toEqual(["hover:text-primary-500"]);

    // Ce que le bloc remplace n'a rien a ecrire.
    expect(manque("text-2xl font-bold text-primary-500 mb-3")).toEqual([]);
    expect(manque("bg-white text-primary-500 font-bold")).toEqual([]);
    expect(manque("text-gray-700 hover:text-primary-500")).toEqual([]);
    // La jumelle, dans un ordre ou dans l'autre.
    expect(manque("text-primary-600 dark:text-accent-300")).toEqual([]);
    expect(
      manque("group-hover:text-primary-500 dark:group-hover:text-accent-300"),
    ).toEqual([]);
    expect(manque("hover:text-primary-600 hover:dark:text-accent-300")).toEqual(
      [],
    );
    expect(
      manque(
        "aria-[current=page]:text-primary-500 dark:aria-[current=page]:text-accent-300",
      ),
    ).toEqual([]);
    // Une couleur ecrite entre crochets, deux-points compris.
    expect(
      manque("text-primary-600 dark:text-[color:var(--md-primary)]"),
    ).toEqual([]);
    // Sur un fond garde blanc, le marine reste lisible ; et une classe
    // remplacee y redit sa couleur du mode clair.
    expect(manque("bg-white dark:bg-white text-primary-600")).toEqual([]);
    expect(
      manque("bg-white dark:bg-white text-primary-500 dark:text-primary-500"),
    ).toEqual([]);
    // Ni un fond, ni une nuance claire, ni une variante `dark:` ne sont des
    // textes primaires a surveiller.
    expect(manque("bg-primary-500 text-white")).toEqual([]);
    expect(manque("text-primary-50")).toEqual([]);
    expect(manque("text-white dark:text-primary-600")).toEqual([]);
  });

  it("la regle suit ce que la feuille remplace", () => {
    expect(sansJumelle("text-primary-500", new Set())).toEqual([
      "text-primary-500",
    ]);
    expect(
      sansJumelle("text-primary-600", new Set(["text-primary-600"])),
    ).toEqual([]);
  });

  it("les ecrans sont bien relus", () => {
    // Les deux pages ou un defaut a ete vu, un composant, une table de classes.
    expect(SOURCES).toContain("app/securite/rapport-audit/page.tsx");
    expect(SOURCES).toContain("app/certificat/page.tsx");
    expect(SOURCES).toContain("components/HeaderBar.tsx");
    expect(SOURCES).toContain("lib/shop.ts");
    // Sans texte dans la couleur primaire, la regle ne verifierait rien.
    expect(TEXTES_PRIMAIRES.length).toBeGreaterThan(0);
  });

  it("un texte dans la couleur primaire reste lisible en mode sombre", () => {
    const manques = TEXTES_PRIMAIRES.flatMap(({ lieu, classes }) =>
      sansJumelle(classes).map((c) => `${lieu} ${c}`),
    );
    expect(
      manques,
      "ecrire la jumelle dark: dans la meme chaine que la classe : dark:text-accent-300 sur un fond qui devient sombre (dark:hover:text-accent-300 pour un survol), la couleur du mode clair (dark:text-primary-500) sur un fond garde blanc",
    ).toEqual([]);
  });
});
