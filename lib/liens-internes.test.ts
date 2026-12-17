// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un lien interne ecrit dans le code mene a une page qui existe.
//
// Le 17 decembre 2026, le bouton « Tester la démo publique » de /tarifs
// repondait 404 en production, comme une dizaine d'autres liens : des pages
// jamais creees, et surtout /demo, qui n'existe que sur l'instance de
// demonstration. Rien ne le signalait : le lien compile, et la page qui le
// porte s'affiche tres bien.
//
// Deux regles, lues dans le code source :
//   1. tout href, toute redirection interne et toute adresse du plan du site
//      correspondent a une route de app/ ou a un fichier de public/ ;
//   2. /demo ne s'ecrit en dur que la ou l'instance a deja ete verifiee.
//      Partout ailleurs, passer par lib/demo-mode/lien-demo.ts.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RACINE = process.cwd();

function* fichiers(dossier: string): Generator<string> {
  for (const nom of readdirSync(join(RACINE, dossier))) {
    if (nom.startsWith(".") && nom !== ".well-known") continue;
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) yield* fichiers(chemin);
    else yield chemin;
  }
}

// --- Les routes ------------------------------------------------------------

/** Segments d'URL d'un dossier de app/, sans les groupes ni les slots. */
const ROUTES = [...fichiers("app")]
  .filter((f) => /\/(page|route)\.tsx?$/.test(f))
  .map((f) =>
    f
      .split("/")
      .slice(1, -1)
      .filter((s) => !/^(\(.*\)|@.*)$/.test(s)),
  );

const PUBLICS = new Set(
  [...fichiers("public")].map((f) => `/${relative("public", f)}`),
);

// Une partie calculee du lien, `${...}` dans le code.
const CALCULE = "\u0000";

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function existe(lien: string): boolean {
  const chemin = lien.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (PUBLICS.has(chemin)) return true;
  const segments = chemin.split("/").filter(Boolean);
  return ROUTES.some((route) => {
    const reste = route.findIndex((s) => /^\[\[?\.\.\./.test(s));
    if (reste === -1 && route.length !== segments.length) return false;
    return route.slice(0, reste === -1 ? undefined : reste).every((s, i) => {
      if (i >= segments.length) return false;
      if (s.startsWith("[")) return true;
      const motif = segments[i].split(CALCULE).map(echapper).join(".*");
      return new RegExp(`^${motif}$`).test(s);
    });
  });
}

// --- Les liens -------------------------------------------------------------

/** Les valeurs qu'une expression peut prendre, quand elles se lisent. */
function valeurs(noeud: ts.Node | undefined): string[] {
  if (!noeud) return [];
  if (ts.isStringLiteralLike(noeud)) return [noeud.text];
  if (ts.isTemplateExpression(noeud))
    return [
      noeud.head.text +
        noeud.templateSpans.map((s) => CALCULE + s.literal.text).join(""),
    ];
  if (ts.isConditionalExpression(noeud))
    return [...valeurs(noeud.whenTrue), ...valeurs(noeud.whenFalse)];
  if (ts.isBinaryExpression(noeud))
    return [...valeurs(noeud.left), ...valeurs(noeud.right)];
  if (
    ts.isJsxExpression(noeud) ||
    ts.isParenthesizedExpression(noeud) ||
    ts.isAsExpression(noeud)
  )
    return valeurs(noeud.expression);
  return [];
}

/** redirect("/x"), permanentRedirect("/x"), router.push("/x"). */
function estNavigation(appel: ts.CallExpression): boolean {
  const f = appel.expression;
  if (ts.isIdentifier(f)) return /^(permanentR|r)edirect$/.test(f.text);
  return (
    ts.isPropertyAccessExpression(f) &&
    f.expression.getText() === "router" &&
    /^(push|replace)$/.test(f.name.text)
  );
}

function liensInternes(chemin: string, texte: string) {
  const source = ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    chemin.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const liens: { lien: string; ou: string }[] = [];
  // Le plan du site range ses adresses sous `path`.
  const cle = chemin === "app/sitemap.ts" ? "path" : "href";
  const visiter = (noeud: ts.Node) => {
    let trouves: string[] = [];
    if (
      (ts.isJsxAttribute(noeud) || ts.isPropertyAssignment(noeud)) &&
      noeud.name.getText() === cle
    )
      trouves = valeurs(noeud.initializer);
    else if (ts.isCallExpression(noeud) && estNavigation(noeud))
      trouves = valeurs(noeud.arguments[0]);
    const ligne =
      source.getLineAndCharacterOfPosition(noeud.getStart()).line + 1;
    for (const lien of trouves)
      if (/^\/(?!\/)/.test(lien))
        liens.push({ lien, ou: `${chemin}:${ligne}` });
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return liens;
}

const LIENS = ["app", "components", "lib"]
  .flatMap((d) => [...fichiers(d)])
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .flatMap((f) => liensInternes(f, readFileSync(join(RACINE, f), "utf8")));

const lisible = ({ lien, ou }: { lien: string; ou: string }) =>
  `${lien.replaceAll(CALCULE, "${…}")}  (${ou})`;

// --- Les regles ------------------------------------------------------------

// Ces fichiers verifient DEMO_MODE avant d'ecrire /demo, ou ne s'affichent
// que sur l'instance de demonstration.
const CONNAISSENT_L_INSTANCE =
  /^(app\/demo\/|lib\/demo-mode\/|app\/inscription\/|app\/souscrire\/|components\/(HeaderBar|SiteFooter|DemoBanner)\.tsx:)/;

describe("les liens internes ecrits dans le code", () => {
  it("menent a une route de app/ ou a un fichier de public/", () => {
    expect(LIENS.filter((l) => !existe(l.lien)).map(lisible)).toEqual([]);
  });

  it("ne menent pas a /demo, qui repond 404 hors de l'instance de demo", () => {
    const enDur = LIENS.filter(
      (l) =>
        /^\/demo(?![^/?#])/.test(l.lien) && !CONNAISSENT_L_INSTANCE.test(l.ou),
    );
    expect(enDur.map(lisible)).toEqual([]);
  });

  it("sont bien lus : le releve n'est pas vide, et il voit un lien mort", () => {
    expect(LIENS.length).toBeGreaterThan(500);
    const essai = liensInternes(
      "essai.tsx",
      `const a = <Link href={ok ? "/tarifs#pro" : "/nulle-part"} />;
       const b = { href: \`/librairie/\${slug}\` };
       const c = <a href="https://ailleurs.example/x" />;
       redirect("/absente?x=1");`,
    );
    expect(essai.map((l) => [l.lien, existe(l.lien)])).toEqual([
      ["/tarifs#pro", true],
      ["/nulle-part", false],
      [`/librairie/${CALCULE}`, true],
      ["/absente?x=1", false],
    ]);
  });
});
