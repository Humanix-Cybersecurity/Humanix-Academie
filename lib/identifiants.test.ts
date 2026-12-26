// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que la typographie ne doit jamais toucher : les IDENTIFIANTS.
//
// Le 10 mai 2026, une passe d'accents sur les textes de l'interface a aussi
// accentue des identifiants. Le plus grave : la route SCIM lisait la cle
// "Operations" (RFC 7644) avec un accent, et a refuse tout PATCH standard de
// la v1.0.0 a la v1.18.0. La meme passe avait casse six ancres de sommaire
// des pages legales et deux libelles du fil d'Ariane de la console.
//
// Un identifiant (cle d'un protocole, nom de variable, ancre, segment d'URL)
// n'est pas du francais : il s'ecrit en ASCII. Ces tests echouent des qu'un
// accent y revient. Le comportement de la route SCIM, lui, est tenu par
// app/scim/v2/Users/[id]/route.test.ts.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { PAGES_HORS_MENU } from "@/lib/admin/fil-ariane";

const RACINE = process.cwd();
const HORS_ASCII = /[^\x00-\x7f]/;

function* fichiers(dossier: string, extensions: RegExp): Generator<string> {
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules" || nom.startsWith(".")) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) yield* fichiers(chemin, extensions);
    else if (extensions.test(nom)) yield chemin;
  }
}

const lire = (chemin: string) => readFileSync(join(RACINE, chemin), "utf8");

// --- 1. Le code ------------------------------------------------------------

// Cles d'objet qui sont du TEXTE : un libelle affiche tel quel, un mot que
// l'on reconnait dans une date. Toute autre cle accentuee fait echouer le
// test : la lire, et ne l'ajouter ici que si c'est bien du texte.
const CLES_QUI_SONT_DU_TEXTE: Record<string, string[]> = {
  "app/comparatif/page.tsx": ["Intégrations", "Écosystème"],
  "lib/breaches/parsers.ts": ["février", "août", "décembre"],
  "prisma/seed.ts": ["Comptabilité", "Développement"],
};

const DOSSIERS_DE_CODE = [
  "app",
  "components",
  "lib",
  "prisma",
  "scripts",
  "connectors/mcp-server/src",
];

/** Identifiants hors ASCII d'un source, sous la forme "nom (role) ligne N". */
function identifiantsAccentues(chemin: string, texte: string): string[] {
  const source = ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    chemin.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const permis = new Set(CLES_QUI_SONT_DU_TEXTE[chemin] ?? []);
  const trouves: string[] = [];
  const visiter = (noeud: ts.Node) => {
    if (
      (ts.isIdentifier(noeud) || ts.isPrivateIdentifier(noeud)) &&
      HORS_ASCII.test(noeud.text)
    ) {
      const parent = noeud.parent;
      const cleDeTexte =
        ts.isPropertyAssignment(parent) &&
        parent.name === noeud &&
        permis.has(noeud.text);
      if (!cleDeTexte) {
        const { line } = source.getLineAndCharacterOfPosition(noeud.getStart());
        trouves.push(
          `${chemin}:${line + 1} ${noeud.text} (${ts.SyntaxKind[parent.kind]})`,
        );
      }
    }
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return trouves;
}

describe("le code : aucun identifiant accentue", () => {
  it("le detecteur voit un acces, une declaration, un type et une cle", () => {
    const vus = identifiantsAccentues(
      "essai.ts",
      [
        "type Corps = { Opérations?: unknown[] };",
        "const corps: Corps = {};",
        "const catégories = corps.Opérations;",
        "const reponse = { Opérations: [], normal: 1 };",
        '// un commentaire accentué et une "chaîne" ne comptent pas',
        'const texte = "Opérations";',
      ].join("\n"),
    );
    expect(vus).toEqual([
      "essai.ts:1 Opérations (PropertySignature)",
      "essai.ts:3 catégories (VariableDeclaration)",
      "essai.ts:3 Opérations (PropertyAccessExpression)",
      "essai.ts:4 Opérations (PropertyAssignment)",
    ]);
  });

  it("aucun, hors les cles d'objet reconnues comme du texte", () => {
    const trouves: string[] = [];
    let lus = 0;
    for (const dossier of DOSSIERS_DE_CODE) {
      for (const absolu of fichiers(join(RACINE, dossier), /\.(ts|tsx|mts)$/)) {
        const texte = readFileSync(absolu, "utf8");
        lus++;
        if (!HORS_ASCII.test(texte)) continue;
        trouves.push(...identifiantsAccentues(relative(RACINE, absolu), texte));
      }
    }
    // Le parcours a bien lu le depot (plus d'un millier de sources).
    expect(lus).toBeGreaterThan(1000);
    expect(trouves).toEqual([]);
  }, 60_000);

  it("chaque exception existe encore la ou elle est declaree", () => {
    for (const [chemin, cles] of Object.entries(CLES_QUI_SONT_DU_TEXTE)) {
      const texte = lire(chemin);
      for (const cle of cles) {
        expect(texte, `${chemin} : ${cle}`).toMatch(
          new RegExp(`(^|[\\s{,])${cle}:`, "m"),
        );
      }
    }
  });
});

// --- 2. Les sommaires des pages legales --------------------------------------

describe("les sommaires des pages legales menent a une section", () => {
  const pages = [...fichiers(join(RACINE, "app"), /^page\.tsx$/)]
    .map((absolu) => relative(RACINE, absolu))
    .filter((chemin) => /\btoc=\{/.test(lire(chemin)));

  it("les six pages a sommaire sont trouvees", () => {
    expect(pages.sort()).toEqual([
      "app/accessibilite/page.tsx",
      "app/cgu/page.tsx",
      "app/cgv/page.tsx",
      "app/confidentialite/page.tsx",
      "app/cookies/page.tsx",
      "app/mentions-legales/page.tsx",
    ]);
  });

  it.each(pages)("%s : chaque entree a sa section, en ASCII", (chemin) => {
    const texte = lire(chemin);
    const entrees = [...texte.matchAll(/\{\s*id:\s*"([^"]+)",\s*label:/g)].map(
      (m) => m[1],
    );
    const sections = new Set(
      [...texte.matchAll(/\bid=(?:"([^"]+)"|\{"([^"]+)"\})/g)].map(
        (m) => m[1] ?? m[2],
      ),
    );
    expect(entrees.length).toBeGreaterThan(3);
    for (const id of entrees) {
      // Le lien est rendu par components/legal/LegalLayout.tsx : href="#id".
      expect(id, `${chemin} : ancre "${id}"`).toMatch(/^[a-z0-9-]+$/);
      expect(sections.has(id), `${chemin} : aucune section id="${id}"`).toBe(
        true,
      );
    }
  });

  it("le composant fabrique bien le lien a partir de l'id", () => {
    expect(lire("components/legal/LegalLayout.tsx")).toContain(
      "href={`#${item.id}`}",
    );
  });
});

// --- 3. Le fil d'Ariane de la console ----------------------------------------

describe("le fil d'Ariane de la console", () => {
  // Les cles sont des routes : "/admin/incidents/[id]".
  const cles = Object.keys(PAGES_HORS_MENU);

  const segments = new Set<string>();
  const descendre = (dossier: string) => {
    for (const nom of readdirSync(dossier)) {
      const chemin = join(dossier, nom);
      if (!statSync(chemin).isDirectory()) continue;
      segments.add(nom);
      descendre(chemin);
    }
  };
  if (existsSync(join(RACINE, "app/admin")))
    descendre(join(RACINE, "app/admin"));

  it("la table des noms est lue", () => {
    expect(cles.length).toBeGreaterThan(10);
    expect(cles).toContain("/admin/conformite-rgpd/aipd");
    expect(cles).toContain("/admin/phishing/generer");
  });

  it.each(cles)("la cle %s s'ecrit comme les dossiers de /admin", (cle) => {
    expect(cle).toMatch(/^\/admin(\/(\[[A-Za-z]+\]|[a-z0-9-]+))+$/);
    for (const segment of cle.split("/").slice(2)) {
      expect(
        segments.has(segment),
        `aucun dossier ${segment} sous app/admin`,
      ).toBe(true);
    }
  });
});

// --- 4. Les chemins affiches ---------------------------------------------------

describe("un chemin affiche a l'ecran s'ecrit comme il se tape", () => {
  it("aucun texte de lien n'est un chemin accentue", () => {
    const fautifs: string[] = [];
    for (const dossier of ["app", "components"]) {
      for (const absolu of fichiers(join(RACINE, dossier), /\.tsx$/)) {
        const lignes = readFileSync(absolu, "utf8").split("\n");
        lignes.forEach((ligne, i) => {
          // Une ligne JSX reduite a un chemin : "/securite", jamais "/sécurité".
          if (/^\s*\/[a-z0-9/-]*[^\x00-\x7f][^\s<>{}]*\s*$/.test(ligne)) {
            fautifs.push(
              `${relative(RACINE, absolu)}:${i + 1} ${ligne.trim()}`,
            );
          }
        });
      }
    }
    expect(fautifs).toEqual([]);
  });
});
