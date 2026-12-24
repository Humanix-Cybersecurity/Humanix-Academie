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

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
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

/** Les adresses http(s) qu'un fichier ecrit en position de valeur de repli. */
function replis(chemin: string, texte: string): Repli[] {
  const source = ts.createSourceFile(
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

const CODE = /\.(tsx?|[cm]?js)$/;

// Un fichier n'est pas relu ici : la route qui sert le manifeste du complement
// Outlook. Son adresse par defaut se corrige avec les autres adresses des
// complements de messagerie, et se garde sur le manifeste qu'elle sert.
const RELU_AILLEURS = "app/api/integrations/outlook/manifest.xml/route.ts";

const SOURCES = [
  ...["app", "components", "lib", "prisma", "scripts"].flatMap((d) => [
    ...fichiers(d),
  ]),
  // proxy.ts, next.config.mjs, instrumentation.ts...
  ...readdirSync(RACINE).filter((f) => statSync(join(RACINE, f)).isFile()),
].filter(
  (f) => CODE.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && f !== RELU_AILLEURS,
);

const REPLIS = SOURCES.flatMap((f) =>
  replis(f, readFileSync(join(RACINE, f), "utf8")),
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

// --- Ce que rend une instance ----------------------------------------------

// Deux des modules corriges, charges comme le serait une instance : ils lisent
// leur adresse une fois, au chargement.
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
  return {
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
    const { robots, slack } = await instance({});
    expect(robots.host).toBe(PRODUIT);
    expect(robots.sitemap).toBe(`${PRODUIT}/sitemap.xml`);
    expect(slack).toContain(`${PRODUIT}/admin/business`);
    expect(slack).not.toContain("humanix-cybersecurity.fr");
  });

  it("suit AUTH_URL quand la variable est vide, comme dans une image construite sans elle", async () => {
    const { robots, slack } = await instance({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_BASE_URL: "",
      AUTH_URL: "https://academie.entreprise.example",
    });
    expect(robots.host).toBe("https://academie.entreprise.example");
    expect(robots.sitemap).toBe(
      "https://academie.entreprise.example/sitemap.xml",
    );
    expect(slack).toContain(
      "https://academie.entreprise.example/admin/business",
    );
  });

  it("suit la variable quand elle est reglee, sans barre finale en double", async () => {
    const { robots } = await instance({
      NEXT_PUBLIC_APP_URL: "https://academie.entreprise.example/",
      AUTH_URL: "https://autre.entreprise.example",
    });
    expect(robots.sitemap).toBe(
      "https://academie.entreprise.example/sitemap.xml",
    );
  });
});
