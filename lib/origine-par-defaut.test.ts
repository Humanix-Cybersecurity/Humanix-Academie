// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'adresse de l'instance ne retombe jamais sur le site de la societe.
//
// Le 24 decembre 2026, treize lectures de NEXT_PUBLIC_APP_URL avaient pour
// valeur par defaut https://humanix-cybersecurity.fr : la vitrine de la
// societe, qui ne sert aucune page ni route du produit. Sans la variable, le
// plan du site, les liens des webhooks, le QR code d'une affiche de quishing
// et le lien d'une invitation « famille », jeton compris, partaient vers un
// site qui repond 404. La production regle la variable : rien ne le montrait.
//
// La regle, lue dans le code source : une adresse de la vitrine n'est jamais
// une valeur de repli. Ni a droite de `??` ou de `||`, ni dans la branche
// « sinon » d'un `x ? x : ...`, ni comme valeur par defaut d'un parametre ou
// d'une destructuration, ni dans un `return` pose sous une condition. Une
// constante du fichier qui vaut cette adresse est suivie.
//
// L'adresse de l'instance se demande a getAppBaseUrl() de
// lib/subdomain-tenant.ts. Un lien vers le site de la societe (pied d'un
// courriel, auteur d'une page) reste permis : ce n'est pas un repli.
//
// Seconde regle, venue avec les lectures qui restaient : l'adresse de
// l'instance ne se lit dans l'environnement qu'a cet endroit. Chacune des
// autres lectures de NEXT_PUBLIC_APP_URL portait sa propre valeur de repli,
// et l'image que publie le depot est construite avec la variable vide : Next
// fige alors "" dans le code. Un `?? defaut` y rendait un lien relatif, un
// `|| "http://localhost:3000"` un lien vers le poste de qui lit le courriel,
// quoi que dise l'environnement du conteneur. Les lectures admises sont
// listees plus bas, chacune avec sa raison.
//
// Troisieme regle : aucun module qui lit la variable ne part dans le code
// envoye au navigateur, qui ne recoit jamais AUTH_URL.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

const RACINE = process.cwd();
const PRODUIT = "https://humanix-academie.fr";
const VITRINE = /^https?:\/\/(www\.)?humanix-cybersecurity\.fr(?![\w.-])/i;

function* fichiers(dossier: string): Generator<string> {
  for (const nom of readdirSync(join(RACINE, dossier))) {
    if (nom.startsWith(".") || nom === "node_modules") continue;
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) yield* fichiers(chemin);
    else yield chemin;
  }
}

// --- Le releve -------------------------------------------------------------

type Repli = { adresse: string; ou: string };

const REPLI = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
]);

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `texte` figure dans `condition` comme une expression entiere. */
const teste = (condition: string, texte: string) =>
  new RegExp(`(^|[^\\w$.])${echapper(texte)}($|[^\\w$])`).test(condition);

const analyser = (chemin: string, texte: string) =>
  ts.createSourceFile(
    chemin,
    texte,
    ts.ScriptTarget.Latest,
    true,
    chemin.endsWith("x")
      ? ts.ScriptKind.TSX
      : chemin.endsWith("js")
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS,
  );

/** Les adresses http(s) qu'un fichier ecrit en position de valeur de repli. */
function replisDe(source: ts.SourceFile): Repli[] {
  const chemin = source.fileName;

  // Les constantes du fichier, pour suivre `?? DEFAUT`. Un nom declare deux
  // fois (ou porte par un parametre) n'est pas suivi : on ne sait pas lequel.
  const constantes = new Map<string, ts.Expression | null>();
  const relever = (noeud: ts.Node) => {
    if (
      (ts.isVariableDeclaration(noeud) ||
        ts.isParameter(noeud) ||
        ts.isBindingElement(noeud)) &&
      ts.isIdentifier(noeud.name)
    ) {
      const nom = noeud.name.text;
      const constante =
        ts.isVariableDeclaration(noeud) &&
        Boolean(noeud.parent.flags & ts.NodeFlags.Const) &&
        noeud.initializer;
      constantes.set(nom, constantes.has(nom) ? null : constante || null);
    }
    ts.forEachChild(noeud, relever);
  };
  relever(source);

  const enCours = new Set<string>();
  /** Le debut des chaines qu'une expression peut valoir, quand il se lit. */
  const valeurs = (noeud: ts.Node | undefined): string[] => {
    if (!noeud) return [];
    if (ts.isStringLiteralLike(noeud)) return [noeud.text];
    if (ts.isTemplateExpression(noeud)) return [noeud.head.text];
    if (ts.isIdentifier(noeud)) {
      const valeur = constantes.get(noeud.text);
      if (!valeur || enCours.has(noeud.text)) return [];
      enCours.add(noeud.text);
      const lues = valeurs(valeur);
      enCours.delete(noeud.text);
      return lues;
    }
    if (ts.isConditionalExpression(noeud))
      return [...valeurs(noeud.whenTrue), ...valeurs(noeud.whenFalse)];
    if (ts.isBinaryExpression(noeud))
      return noeud.operatorToken.kind === ts.SyntaxKind.PlusToken
        ? valeurs(noeud.left)
        : [...valeurs(noeud.left), ...valeurs(noeud.right)];
    if (
      ts.isParenthesizedExpression(noeud) ||
      ts.isAsExpression(noeud) ||
      ts.isSatisfiesExpression(noeud) ||
      ts.isNonNullExpression(noeud) ||
      // "https://…".replace(…), new URL("https://…").host
      ts.isPropertyAccessExpression(noeud) ||
      ts.isCallExpression(noeud)
    )
      return valeurs(noeud.expression);
    if (ts.isNewExpression(noeud)) return valeurs(noeud.arguments?.[0]);
    return [];
  };

  const trouves = new Map<string, Repli>();
  const noter = (valeur: ts.Node | undefined, repere: ts.Node) => {
    const ligne =
      source.getLineAndCharacterOfPosition(repere.getStart()).line + 1;
    for (const adresse of valeurs(valeur))
      if (/^https?:\/\//i.test(adresse))
        trouves.set(`${ligne}:${adresse}`, {
          adresse,
          ou: `${chemin}:${ligne}`,
        });
  };

  const visiter = (noeud: ts.Node, sousCondition: boolean) => {
    if (ts.isBinaryExpression(noeud) && REPLI.has(noeud.operatorToken.kind))
      noter(noeud.right, noeud.right);
    else if (ts.isConditionalExpression(noeud)) {
      // `x ? x : defaut`, et la forme retournee `!x ? defaut : x`.
      const condition = noeud.condition.getText();
      if (teste(condition, noeud.whenTrue.getText()))
        noter(noeud.whenFalse, noeud.whenFalse);
      if (teste(condition, noeud.whenFalse.getText()))
        noter(noeud.whenTrue, noeud.whenTrue);
    } else if (
      (ts.isParameter(noeud) || ts.isBindingElement(noeud)) &&
      noeud.initializer
    )
      noter(noeud.initializer, noeud.initializer);
    else if (ts.isReturnStatement(noeud) && sousCondition)
      noter(noeud.expression, noeud);

    const dessous = ts.isFunctionLike(noeud)
      ? false
      : sousCondition ||
        ts.isIfStatement(noeud) ||
        ts.isCatchClause(noeud) ||
        ts.isCaseOrDefaultClause(noeud);
    ts.forEachChild(noeud, (enfant) => visiter(enfant, dessous));
  };
  visiter(source, false);
  return [...trouves.values()];
}

const replis = (chemin: string, texte: string) =>
  replisDe(analyser(chemin, texte));

const CODE = /\.(tsx?|[cm]?js)$/;

// Un fichier n'est pas relu pour ses replis : la route qui sert le manifeste
// du complement Outlook. Son adresse par defaut se corrige avec les autres
// adresses des complements de messagerie, et se garde sur le manifeste
// qu'elle sert.
const RELU_AILLEURS = "app/api/integrations/outlook/manifest.xml/route.ts";

// Tout le code du produit, lu et analyse une fois.
const ARBRES = [
  ...["app", "components", "lib", "prisma", "scripts"].flatMap((d) => [
    ...fichiers(d),
  ]),
  // proxy.ts, next.config.mjs, instrumentation.ts...
  ...readdirSync(RACINE).filter((f) => statSync(join(RACINE, f)).isFile()),
]
  .filter((f) => CODE.test(f) && !/\.(test|spec)\.tsx?$/.test(f))
  .map((f) => analyser(f, readFileSync(join(RACINE, f), "utf8")));

const SOURCES = ARBRES.map((a) => a.fileName).filter(
  (f) => f !== RELU_AILLEURS,
);

const REPLIS = ARBRES.filter((a) => a.fileName !== RELU_AILLEURS).flatMap(
  replisDe,
);

const versLaVitrine = (releve: Repli[]) =>
  releve.filter((r) => VITRINE.test(r.adresse));

const lisible = ({ adresse, ou }: Repli) => `${adresse}  (${ou})`;

// --- La regle --------------------------------------------------------------

// Les formes des treize lignes du 24 decembre, puis celles qu'une correction
// hative pourrait prendre.
const REFUSEES: [string, string][] = [
  [
    "un `??`, constante de module ou locale (douze lignes sur treize)",
    `const PROD_URL =
       process.env.NEXT_PUBLIC_APP_URL ?? "https://humanix-cybersecurity.fr";`,
  ],
  [
    "un `||` (la mise en page)",
    `const SITE_URL_RUNTIME =
       process.env.NEXT_PUBLIC_APP_URL || "https://humanix-cybersecurity.fr";`,
  ],
  [
    "un `??` entre parentheses, suivi d'appels (les audits externes)",
    `const PROD_HOST = (
       process.env.NEXT_PUBLIC_APP_URL ?? "https://humanix-cybersecurity.fr"
     )
       .replace(/^https?:\\/\\//, "")
       .replace(/\\/$/, "");`,
  ],
  [
    "un `??` dans un gabarit, adresse suivie d'un chemin",
    "const plan = `${process.env.NEXT_PUBLIC_APP_URL ?? `https://www.humanix-cybersecurity.fr/${dossier}`}/sitemap.xml`;",
  ],
  [
    "une constante intermediaire",
    `const DEFAUT = "https://humanix-cybersecurity.fr";
     const base = (process.env.AUTH_URL || DEFAUT).replace(/\\/$/, "");`,
  ],
  [
    "un ternaire de repli",
    `const u = process.env.AUTH_URL;
     const base = u ? u : "https://humanix-cybersecurity.fr";`,
  ],
  [
    "un ternaire de repli retourne",
    `const base = !process.env.AUTH_URL
       ? new URL("https://humanix-cybersecurity.fr").origin
       : process.env.AUTH_URL;`,
  ],
  [
    "la valeur par defaut d'un parametre",
    `export function lien(base = "https://humanix-cybersecurity.fr") {
       return base + "/tarifs";
     }`,
  ],
  [
    "la valeur par defaut d'une destructuration",
    `const { NEXT_PUBLIC_APP_URL: base = "https://humanix-cybersecurity.fr" } =
       process.env;`,
  ],
  [
    "un retour sous condition",
    `function base() {
       const u = process.env.NEXT_PUBLIC_APP_URL;
       if (!u) return "https://humanix-cybersecurity.fr";
       return u;
     }`,
  ],
  [
    "un retour dans un `catch`",
    `function base() {
       try {
         return new URL(process.env.AUTH_URL!).origin;
       } catch {
         return "https://humanix-cybersecurity.fr";
       }
     }`,
  ],
];

const PERMISES: [string, string][] = [
  [
    "l'auteur d'une page",
    `const auteur = { name: "Humanix Cybersecurity", url: "https://humanix-cybersecurity.fr" };`,
  ],
  [
    "un lien dans le pied d'un courriel",
    `const pied = nom ?? '<a href="https://humanix-cybersecurity.fr">humanix-cybersecurity.fr</a>';`,
  ],
  [
    "une adresse de courriel",
    `const contact = saisi ?? "contact@humanix-cybersecurity.fr";`,
  ],
  [
    "un choix entre deux liens, qui n'est pas un repli",
    `const lien = estDemo ? "/demo" : "https://humanix-cybersecurity.fr";`,
  ],
  [
    "une fonction qui rend toujours le site de la societe",
    `function societe() { return "https://humanix-cybersecurity.fr"; }`,
  ],
  [
    "un nom porte par deux variables, dont une seule vaut la vitrine",
    `const url = "https://humanix-cybersecurity.fr";
     function lien(url: string | undefined) { return url ?? "/"; }`,
  ],
];

describe("la vitrine de la societe", () => {
  it("n'est jamais une valeur de repli dans le code", () => {
    expect(versLaVitrine(REPLIS).map(lisible)).toEqual([]);
  });

  it("le releve lit le code : il voit les replis qui existent", () => {
    expect(SOURCES.length).toBeGreaterThan(800);
    expect(SOURCES).toContain("proxy.ts");
    expect(SOURCES).toContain("app/robots.ts");
    expect(REPLIS.length).toBeGreaterThan(10);
    // Un repli connu, sous une autre adresse : le lien vers la demo.
    expect(
      REPLIS.filter((r) => r.ou.startsWith("lib/demo-mode/lien-demo.ts:")).map(
        (r) => r.adresse,
      ),
    ).toEqual(["https://demo.humanix-academie.fr"]);
  });

  it.each(REFUSEES)("refuse %s", (_forme, code) => {
    expect(versLaVitrine(replis("essai.ts", code))).toHaveLength(1);
  });

  it.each(PERMISES)("laisse passer %s", (_forme, code) => {
    expect(versLaVitrine(replis("essai.ts", code))).toEqual([]);
  });

  it("laisse passer le domaine du produit, et un domaine qui commence pareil", () => {
    const releve = replis(
      "essai.ts",
      `const a = process.env.NEXT_PUBLIC_APP_URL ?? "https://humanix-academie.fr";
       const b = ailleurs ?? "https://humanix-cybersecurity.fr.example";`,
    );
    expect(releve.map((r) => r.adresse)).toEqual([
      "https://humanix-academie.fr",
      "https://humanix-cybersecurity.fr.example",
    ]);
    expect(versLaVitrine(releve)).toEqual([]);
  });
});

// --- Les lectures de la variable -------------------------------------------

const NOM = "NEXT_PUBLIC_APP_URL";

/**
 * Les lignes ou le code d'un fichier nomme la variable : une lecture de
 * `process.env` en notation pointee ou entre crochets, une destructuration,
 * un alias. Un commentaire ou un message qui la cite ne compte pas.
 */
function mentionsDe(source: ts.SourceFile): number[] {
  const lignes: number[] = [];
  const visiter = (noeud: ts.Node) => {
    if (
      (ts.isIdentifier(noeud) || ts.isStringLiteralLike(noeud)) &&
      noeud.text === NOM
    )
      lignes.push(
        source.getLineAndCharacterOfPosition(noeud.getStart()).line + 1,
      );
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return lignes;
}

// Ce qui lit encore la variable, et pourquoi. Le nombre est celui des
// mentions du nom dans le code du fichier : en ajouter une, ou en retirer
// une, se decide ici.
//
// Authentification, resolution des espaces et licence la lisent chacune a
// leur facon : leur propre ordre entre les variables, et `??` la ou
// getAppBaseUrl() ecrit `||`. Les faire passer par la fonction changerait le
// domaine d'un cookie de session, une partie de confiance WebAuthn, le
// sous-domaine d'un espace ou le domaine auquel une licence est comparee : ce
// n'est pas l'affaire d'une correction d'adresses, et cela se decide a part.
type Admise = { mentions: number; raison: string };
const ADMISES: Record<string, Admise> = {
  "lib/subdomain-tenant.ts": {
    mentions: 2,
    raison:
      "le seul endroit ou l'adresse se lit : getConfiguredAppBaseUrl(), que getAppBaseUrl() appelle ; et getRootDomain(), qui resout les espaces",
  },
  "lib/auth.ts": {
    mentions: 1,
    raison: "authentification : domaine du cookie de session",
  },
  "lib/webauthn.ts": {
    mentions: 2,
    raison:
      "authentification : identifiant et origine de la partie de confiance",
  },
  "lib/tenant-context.ts": {
    mentions: 3,
    raison:
      "resolution des espaces : renvoi vers le sous-domaine de la personne",
  },
  "app/post-login/page.tsx": {
    mentions: 1,
    raison:
      "resolution des espaces : sous-domaine ou envoyer la personne apres sa connexion",
  },
  "lib/license/index.ts": {
    mentions: 1,
    raison: "licence : domaine auquel la licence est comparee",
  },
  "lib/mfa/step-up.ts": {
    mentions: 1,
    raison:
      "authentification : domaine du cookie de second facteur, le meme que celui de la session",
  },
  [RELU_AILLEURS]: {
    mentions: 1,
    raison:
      "manifeste du complement Outlook : son repli est le domaine du produit, garde sur le manifeste qu'elle sert",
  },
};

const LECTURES: [string, string][] = [
  ["la notation pointee", `const a = process.env.NEXT_PUBLIC_APP_URL ?? "";`],
  [
    "la notation entre crochets",
    `const a = process.env["NEXT_PUBLIC_APP_URL"];`,
  ],
  ["une destructuration", `const { NEXT_PUBLIC_APP_URL } = process.env;`],
  [
    "une destructuration renommee",
    `const { NEXT_PUBLIC_APP_URL: base } = process.env;`,
  ],
  [
    "un alias de process.env",
    `const env = process.env;
     const a = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";`,
  ],
];

// Trois tests relisent tout le code du depot. Leur delai est d'une minute :
// sur une machine chargee, les cinq secondes par defaut n'y suffisent pas.
describe("l'adresse de l'instance", () => {
  it("ne se lit dans l'environnement qu'aux endroits admis", () => {
    const releve = Object.fromEntries(
      ARBRES.map((a) => [a.fileName, mentionsDe(a).length] as const).filter(
        ([, mentions]) => mentions > 0,
      ),
    );
    // Une entree de la table vaut pour un fichier qui existe et lit la
    // variable ce nombre de fois : ni plus, ni moins, ni pour un fichier
    // disparu.
    expect(releve).toEqual(
      Object.fromEntries(
        Object.entries(ADMISES).map(([f, { mentions }]) => [f, mentions]),
      ),
    );
  }, 60_000);

  it.each(LECTURES)("le releve voit %s", (_forme, code) => {
    expect(mentionsDe(analyser("essai.ts", code))).toHaveLength(1);
  });

  it("le releve ne compte ni un commentaire ni un message qui cite la variable", () => {
    const code = `// NEXT_PUBLIC_APP_URL doit etre reglee.
      /** Lit NEXT_PUBLIC_APP_URL. */
      const message = "NEXT_PUBLIC_APP_URL non defini";
      const autre = \`NEXT_PUBLIC_APP_URL / AUTH_URL non defini : \${message}\`;`;
    expect(mentionsDe(analyser("essai.ts", code))).toEqual([]);
  });
});

// --- Ce que recoit le navigateur -------------------------------------------

// getAppBaseUrl() finit sur AUTH_URL, que le navigateur ne recoit jamais. Dans
// une image construite sans NEXT_PUBLIC_APP_URL, ou avec la variable vide, un
// composant client qui l'appellerait rendrait une adresse sur le serveur et
// une autre dans le navigateur : React signale un ecart d'hydratation et
// remplace la premiere par la seconde.
//
// Un composant client qui a besoin de l'adresse la recoit en propriete du
// composant serveur qui le rend. Le releve est fait par module : importer une
// autre fonction de lib/subdomain-tenant.ts depuis un composant client est
// signale aussi.

type Module = { directive: string | null; imports: string[] };

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".mjs", ".cjs"];

/** La directive d'un module, et les modules du depot qu'il importe. */
function moduleDe(
  source: ts.SourceFile,
  existe: (chemin: string) => boolean,
): Module {
  let directive: string | null = null;
  for (const instruction of source.statements) {
    if (
      !ts.isExpressionStatement(instruction) ||
      !ts.isStringLiteral(instruction.expression)
    )
      break;
    if (/^use (client|server)$/.test(instruction.expression.text))
      directive = instruction.expression.text;
  }

  const imports: string[] = [];
  const suivre = (cible: ts.Node | undefined) => {
    if (!cible || !ts.isStringLiteralLike(cible)) return;
    const base = cible.text.startsWith("@/")
      ? cible.text.slice(2)
      : cible.text.startsWith(".")
        ? posix.join(posix.dirname(source.fileName), cible.text)
        : null;
    if (base === null) return;
    const trouve = EXTENSIONS.flatMap((e) => [
      base + e,
      `${base}/index${e}`,
    ]).find(existe);
    if (trouve) imports.push(trouve);
  };
  const visiter = (noeud: ts.Node) => {
    // Un `import type` disparait a la compilation : il n'embarque rien.
    if (ts.isImportDeclaration(noeud) && !noeud.importClause?.isTypeOnly)
      suivre(noeud.moduleSpecifier);
    else if (ts.isExportDeclaration(noeud) && !noeud.isTypeOnly)
      suivre(noeud.moduleSpecifier);
    else if (
      ts.isCallExpression(noeud) &&
      (noeud.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(noeud.expression) &&
          noeud.expression.text === "require"))
    )
      suivre(noeud.arguments[0]);
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return { directive, imports };
}

/**
 * Les modules qui lisent la variable et qu'un composant client embarque,
 * chacun avec le chemin d'imports qui y mene.
 */
function embarques(arbres: ts.SourceFile[]): string[] {
  const noms = new Set(arbres.map((a) => a.fileName));
  const modules = new Map(
    arbres.map((a) => [a.fileName, moduleDe(a, (f) => noms.has(f))]),
  );
  const lecteurs = new Set(
    arbres.filter((a) => mentionsDe(a).length > 0).map((a) => a.fileName),
  );

  const trouves = new Map<string, string>();
  for (const [depart, { directive }] of modules) {
    if (directive !== "use client") continue;
    const file = [[depart]];
    const vus = new Set([depart]);
    for (let i = 0; i < file.length; i++) {
      const chemin = file[i];
      const courant = chemin[chemin.length - 1];
      if (lecteurs.has(courant) && !trouves.has(courant))
        trouves.set(courant, `${courant}  (${chemin.join(" -> ")})`);
      for (const suivant of modules.get(courant)?.imports ?? []) {
        // Une action serveur reste sur le serveur : le navigateur n'en
        // recoit qu'une reference.
        if (
          vus.has(suivant) ||
          modules.get(suivant)?.directive === "use server"
        )
          continue;
        vus.add(suivant);
        file.push([...chemin, suivant]);
      }
    }
  }
  return [...trouves.values()].sort();
}

describe("le code envoye au navigateur", () => {
  it("n'embarque aucun module qui lit l'adresse de l'instance", () => {
    expect(embarques(ARBRES)).toEqual([]);
  }, 60_000);

  it("le releve suit les imports du depot, par alias comme par chemin relatif", () => {
    const noms = new Set(ARBRES.map((a) => a.fileName));
    const de = (nom: string) => {
      const arbre = ARBRES.find((a) => a.fileName === nom);
      return arbre ? moduleDe(arbre, (f) => noms.has(f)) : null;
    };
    expect(de("app/layout.tsx")?.imports).toEqual(
      expect.arrayContaining(["app/providers.tsx", "lib/subdomain-tenant.ts"]),
    );
    expect(de("app/providers.tsx")?.directive).toBe("use client");
    expect(
      ARBRES.filter((a) => de(a.fileName)?.directive === "use client").length,
    ).toBeGreaterThan(100);
  }, 60_000);

  it("voit une lecture a deux imports d'un composant client, par import() et par require(), pas derriere une action serveur", () => {
    const depot = {
      "components/Pied.tsx": `"use client";
        import { lien } from "@/lib/liens";
        import type { Reglage } from "@/lib/reglages";
        import { enregistrer } from "../app/actions";
        export const Pied = () => lien() + String(enregistrer);`,
      "lib/liens.ts": `import { adresse } from "./adresse";
        export const lien = () => adresse() + "/tarifs";`,
      "lib/adresse/index.ts": `export const adresse = () =>
        process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "";`,
      "lib/reglages.ts": `export type Reglage = string;
        export const lu = process.env.NEXT_PUBLIC_APP_URL;`,
      "app/actions.ts": `"use server";
        import { secret } from "@/lib/serveur";
        export async function enregistrer() { return secret; }`,
      "lib/serveur.ts": `export const secret = process.env.NEXT_PUBLIC_APP_URL;`,
      "components/Tete.tsx": `"use client";
        export const charger = () => import("@/lib/tardif");
        export const Tete = () => require("../lib/base").base;`,
      "lib/tardif.ts": `export const tardif = process.env.NEXT_PUBLIC_APP_URL;`,
      "lib/base.ts": `export const base = process.env.NEXT_PUBLIC_APP_URL;`,
    };
    expect(
      embarques(Object.entries(depot).map(([f, code]) => analyser(f, code))),
    ).toEqual([
      "lib/adresse/index.ts  (components/Pied.tsx -> lib/liens.ts -> lib/adresse/index.ts)",
      "lib/base.ts  (components/Tete.tsx -> lib/base.ts)",
      "lib/tardif.ts  (components/Tete.tsx -> lib/tardif.ts)",
    ]);
  });
});

// --- Ce que rend une instance ----------------------------------------------

// Trois des modules corriges, charges comme le serait une instance : ils
// lisent leur adresse une fois, au chargement.
const VARIABLES = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_BASE_URL",
  "AUTH_URL",
] as const;
const AVANT = VARIABLES.map((nom) => [nom, process.env[nom]] as const);

async function instance(
  env: Partial<Record<(typeof VARIABLES)[number], string>>,
) {
  for (const nom of VARIABLES) {
    if (env[nom] === undefined) delete process.env[nom];
    else process.env[nom] = env[nom];
  }
  vi.resetModules();
  const { default: robots } = await import("@/app/robots");
  const { formatSlackBlocks } = await import("@/lib/webhooks/formatters");
  const { OPENAPI_SPEC } = await import("@/lib/openapi/spec");
  return {
    api: OPENAPI_SPEC.servers[0].url,
    robots: robots(),
    slack: JSON.stringify(
      formatSlackBlocks("risk.degraded", "Risque en hausse", "Essai", {}),
    ),
  };
}

describe("une instance sans NEXT_PUBLIC_APP_URL", () => {
  afterEach(() => {
    for (const [nom, valeur] of AVANT) {
      if (valeur === undefined) delete process.env[nom];
      else process.env[nom] = valeur;
    }
    vi.resetModules();
  });

  it("nomme le produit, pas la vitrine, quand rien n'est regle", async () => {
    const { api, robots, slack } = await instance({});
    expect(robots.host).toBe(PRODUIT);
    expect(robots.sitemap).toBe(`${PRODUIT}/sitemap.xml`);
    expect(slack).toContain(`${PRODUIT}/admin/business`);
    expect(slack).not.toContain("humanix-cybersecurity.fr");
    // La specification OpenAPI, elle, ne nomme aucun domaine : elle est
    // rendue a la construction, et un document sans adresse reglee se lit
    // par rapport a l'instance qui le sert.
    expect(api).toBe("/api/v1");
  });

  it("suit AUTH_URL quand la variable est vide, comme dans une image construite sans elle", async () => {
    const { api, robots, slack } = await instance({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_BASE_URL: "",
      AUTH_URL: "https://academie.entreprise.example",
    });
    expect(api).toBe("https://academie.entreprise.example/api/v1");
    expect(robots.host).toBe("https://academie.entreprise.example");
    expect(robots.sitemap).toBe(
      "https://academie.entreprise.example/sitemap.xml",
    );
    expect(slack).toContain(
      "https://academie.entreprise.example/admin/business",
    );
  });

  it("suit la variable quand elle est reglee, sans barre finale en double", async () => {
    const { api, robots } = await instance({
      NEXT_PUBLIC_APP_URL: "https://academie.entreprise.example/",
      AUTH_URL: "https://autre.entreprise.example",
    });
    expect(api).toBe("https://academie.entreprise.example/api/v1");
    expect(robots.sitemap).toBe(
      "https://academie.entreprise.example/sitemap.xml",
    );
  });
});
