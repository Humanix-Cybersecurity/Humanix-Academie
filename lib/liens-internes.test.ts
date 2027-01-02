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
//
// Le 24 decembre 2026, le meme defaut sous une autre forme : quatre lignes de
// public/.well-known/security.txt et dix-sept liens de la documentation
// nommaient le domaine de la vitrine, qui ne sert aucune page du produit.
// Deux regles de plus, sur les adresses completes :
//   3. security.txt ne cite que des adresses que ce test sait verifier, et se
//      dit servi la ou le produit le sert ;
//   4. dans la documentation, une page du produit s'ecrit sous le domaine du
//      produit, et elle existe.
//
// Le meme jour encore, les complements de messagerie : le volet d'Outlook
// postait ses signalements a la vitrine, son manifeste et le module de Gmail
// y cherchaient leur route et leurs icones. Et cinq textes hors de vue de la
// regle 4, dont une affiche a imprimer, ecrivaient une page du produit sous
// le domaine de la vitrine : quatre sans « https:// », un dans un commentaire
// du code. Deux regles encore :
//   5. un complement ne nomme pas la vitrine : les adresses qu'il porte
//      designent l'instance qui le sert, et elles existent ;
//   6. nulle part le domaine de la vitrine n'est suivi du chemin d'une page
//      du produit, avec ou sans « https:// ».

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

// --- Les adresses completes ------------------------------------------------

const PRODUIT = "https://humanix-academie.fr";
const VITRINE = "https://humanix-cybersecurity.fr";
const DEPOT = "https://github.com/Humanix-Cybersecurity/Humanix-Academie";

/** L'ancre que GitHub donne a un titre Markdown. */
const ancre = (titre: string) =>
  titre
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replaceAll(" ", "-");

/** Un fichier du depot et, si une ancre est demandee, un titre qui la porte. */
function existeAuDepot(fichier: string, fragment?: string): boolean {
  let texte: string;
  try {
    texte = readFileSync(join(RACINE, fichier), "utf8");
  } catch {
    return false;
  }
  if (!fragment) return true;
  return texte
    .split("\n")
    .some(
      (l) => /^#{1,6} /.test(l) && ancre(l.replace(/^#+/, "")) === fragment,
    );
}

/**
 * Ce qui cloche dans une adresse complete, ou null.
 *
 * La vitrine n'est pas dans ce depot : ses propres pages ne se verifient pas
 * d'ici. `stricte` refuse donc tout ce qui ne se verifie pas, et sert a
 * security.txt ; sans elle, seules les erreurs certaines sont relevees.
 */
function defaut(adresse: string, stricte = false): string | null {
  const sous = (origine: string) =>
    adresse === origine || adresse.startsWith(`${origine}/`)
      ? adresse.slice(origine.length) || "/"
      : null;

  const auProduit = sous(PRODUIT);
  if (auProduit !== null)
    return existe(auProduit) ? null : "page absente du produit";

  const aLaVitrine = sous(VITRINE);
  if (aLaVitrine !== null && aLaVitrine !== "/" && existe(aLaVitrine))
    return "page du produit ecrite sous le domaine de la vitrine";

  const auDepot = sous(`${DEPOT}/blob/main`);
  if (auDepot !== null) {
    const [fichier, fragment] = auDepot.slice(1).split("#");
    return existeAuDepot(fichier, fragment)
      ? null
      : "fichier ou titre absent du depot";
  }

  return stricte ? "adresse que ce test ne sait pas verifier" : null;
}

// security.txt : `Champ: valeur`, une ligne par champ (RFC 9116).
const SECURITY_TXT = "public/.well-known/security.txt";
const CHAMPS = readFileSync(join(RACINE, SECURITY_TXT), "utf8")
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((l) => {
    const [, nom = "", valeur = ""] = /^([^:]+):\s*(.*)$/.exec(l) ?? [];
    return { nom: nom.trim().toLowerCase(), valeur: valeur.trim() };
  });
const champ = (nom: string) =>
  CHAMPS.filter((c) => c.nom === nom).map((c) => c.valeur);

// La documentation : les fichiers Markdown de la racine, de docs/, de
// public/ et des deux complements de messagerie. Le journal des versions
// raconte le passe, il ne se reecrit pas.
const DOCUMENTATION = [
  ...readdirSync(RACINE).filter((n) => n !== "CHANGELOG.md"),
  ...fichiers("docs"),
  ...fichiers("public"),
  ...fichiers("outlook-addin"),
  ...fichiers("gmail-addon"),
].filter((f) => f.endsWith(".md"));

const ADRESSE = /https:\/\/[^\s<>"'`()[\]]+/g;

function adresses(fichier: string, texte: string) {
  return texte.split("\n").flatMap((ligne, i) =>
    [...ligne.matchAll(ADRESSE)].map((m) => ({
      // La ponctuation qui suit une adresse dans une phrase n'en fait pas partie.
      adresse: m[0].replace(/[.,;:!?*]+$/, ""),
      ou: `${fichier}:${i + 1}`,
    })),
  );
}

describe("les adresses completes", () => {
  it("security.txt donne un contact et une seule echeance, lisibles", () => {
    expect(champ("contact").length).toBeGreaterThan(0);
    for (const contact of champ("contact"))
      expect(contact).toMatch(/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/);
    expect(champ("expires")).toHaveLength(1);
    expect(Number.isNaN(Date.parse(champ("expires")[0]))).toBe(false);
  });

  it("security.txt se dit servi la ou le produit le sert", () => {
    expect(champ("canonical")).toEqual([
      `${PRODUIT}/${relative("public", SECURITY_TXT)}`,
    ]);
  });

  it("security.txt ne cite que des adresses verifiees", () => {
    const citees = CHAMPS.filter((c) => !c.valeur.startsWith("mailto:"))
      .filter((c) => c.valeur.includes("://"))
      .map((c) => ({ ...c, defaut: defaut(c.valeur, true) }));
    expect(citees.length).toBeGreaterThan(1);
    expect(
      citees.filter((c) => c.defaut).map((c) => `${c.nom} : ${c.defaut}`),
    ).toEqual([]);
  });

  it("la documentation ecrit les pages du produit sous son domaine", () => {
    const lues = DOCUMENTATION.flatMap((f) =>
      adresses(f, readFileSync(join(RACINE, f), "utf8")),
    );
    expect(lues.length).toBeGreaterThan(50);
    expect(
      lues
        .map((a) => ({ ...a, defaut: defaut(a.adresse) }))
        .filter((a) => a.defaut)
        .map((a) => `${a.adresse}  (${a.ou}) : ${a.defaut}`),
    ).toEqual([]);
  });

  it("sont bien jugees : les lignes du 24 decembre sont refusees", () => {
    expect(
      [
        `${VITRINE}/.well-known/security.txt`,
        `${VITRINE}/securite/rapport-audit`,
        `${VITRINE}/securite`,
        `${VITRINE}/.well-known/pgp-key.txt`,
      ].map((a) => defaut(a, true)),
    ).toEqual([
      "page du produit ecrite sous le domaine de la vitrine",
      "page du produit ecrite sous le domaine de la vitrine",
      "page du produit ecrite sous le domaine de la vitrine",
      "adresse que ce test ne sait pas verifier",
    ]);
    // Dans une phrase de la documentation, seules les erreurs certaines.
    const essai = adresses(
      "essai.md",
      `Voir [les tarifs](${VITRINE}/tarifs), ${PRODUIT}/nulle-part.\n` +
        `La vitrine : ${VITRINE}, ${VITRINE}/contact.php ; le produit : ${PRODUIT}/tarifs#pro.\n` +
        `[politique](${DEPOT}/blob/main/SECURITY.md#hall-of-fame), ${DEPOT}/blob/main/ABSENT.md`,
    );
    expect(essai.map((a) => [a.adresse, defaut(a.adresse)])).toEqual([
      [
        `${VITRINE}/tarifs`,
        "page du produit ecrite sous le domaine de la vitrine",
      ],
      [`${PRODUIT}/nulle-part`, "page absente du produit"],
      [VITRINE, null],
      [`${VITRINE}/contact.php`, null],
      [`${PRODUIT}/tarifs#pro`, null],
      [`${DEPOT}/blob/main/SECURITY.md#hall-of-fame`, null],
      [`${DEPOT}/blob/main/ABSENT.md`, "fichier ou titre absent du depot"],
    ]);
  });
});

// --- Les complements de messagerie -----------------------------------------

// Ce qu'Outlook et Gmail chargent, et la route qui fabrique le manifeste.
// Ces fichiers sortent du produit : le manifeste part chez Microsoft, le
// script chez Google. Une adresse fausse n'y casse aucune page d'ici.
const VOLET = "public/outlook/taskpane.html";
const MODULE_GMAIL = "gmail-addon/Code.gs";
const COMPLEMENTS = [
  VOLET,
  "app/api/integrations/outlook/manifest.xml/route.ts",
  ...fichiers("outlook-addin"),
  ...fichiers("gmail-addon"),
].filter((f) => !f.endsWith(".md"));

const lire = (fichier: string) => readFileSync(join(RACINE, fichier), "utf8");

/** Dans un complement, la vitrine n'a pas sa place, meme sans chemin. */
function defautComplement(adresse: string): string | null {
  if (adresse === VITRINE || adresse.startsWith(`${VITRINE}/`))
    return "un complement ne nomme pas la vitrine";
  return defaut(adresse);
}

/** L'adresse ou le volet poste ses signalements. */
const adresseDuSignalement = (volet: string) =>
  /\bREPORT_ENDPOINT = "([^"]*)"/.exec(volet)?.[1];

/** Les chemins qu'un script colle a son adresse de base : BASE + "/x". */
const cheminsColles = (script: string) =>
  [...script.matchAll(/\b[A-Z_]+ \+ "(\/[^"]*)"/g)].map((m) => m[1]);

// --- La vitrine suivie d'un chemin -----------------------------------------

// Le domaine seul, sans schema : « humanix-cybersecurity.fr/famille » dans
// un texte est aussi mort que le lien complet.
const SOUS_LA_VITRINE = new RegExp(
  `${echapper(VITRINE.replace("https://", ""))}(/[^\\s<>"'\`()[\\]«»]*)`,
  "g",
);

/** Les pages du produit qu'un texte ecrit sous le domaine de la vitrine. */
function pagesSousLaVitrine(fichier: string, texte: string) {
  return texte.split("\n").flatMap((ligne, i) =>
    [...ligne.matchAll(SOUS_LA_VITRINE)]
      .map((m) => m[1].replace(/[.,;:!?*]+$/, ""))
      .filter((chemin) => chemin !== "/" && existe(chemin))
      .map((chemin) => `${chemin}  (${fichier}:${i + 1})`),
  );
}

// Le code du produit, les complements et la documentation.
const TEXTES = [
  ...["app", "components", "lib"]
    .flatMap((d) => [...fichiers(d)])
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
  ...COMPLEMENTS,
  ...DOCUMENTATION,
];

describe("les complements de messagerie", () => {
  it("ne nomment pas la vitrine, et leurs adresses existent", () => {
    const lues = COMPLEMENTS.flatMap((f) => adresses(f, lire(f)));
    // Le manifeste d'Outlook en porte neuf a lui seul.
    expect(lues.length).toBeGreaterThan(15);
    expect(
      lues
        .map((a) => ({ ...a, defaut: defautComplement(a.adresse) }))
        .filter((a) => a.defaut)
        .map((a) => `${a.adresse}  (${a.ou}) : ${a.defaut}`),
    ).toEqual([]);
  });

  it("le volet d'Outlook poste sur l'instance qui le sert", () => {
    // Une adresse relative : la meme origine que la page, quelle que soit
    // l'instance. Une adresse complete, meme juste, enverrait a une autre
    // instance les signalements d'une instance auto-hebergee.
    const adresse = adresseDuSignalement(lire(VOLET));
    expect(adresse).toMatch(/^\/(?!\/)/);
    expect(existe(adresse ?? "")).toBe(true);
  });

  it("le module de Gmail appelle des chemins qui existent", () => {
    const chemins = cheminsColles(lire(MODULE_GMAIL));
    expect(chemins.length).toBeGreaterThan(1);
    expect(chemins.filter((c) => !existe(c))).toEqual([]);
  });

  it("sont bien juges : les lignes du 24 decembre sont refusees", () => {
    expect(
      [
        `${VITRINE}/api/phishing/report`,
        `${VITRINE}/outlook/icon-64.png`,
        // Le domaine seul : AppDomain du manifeste, base du module de Gmail,
        // valeur par defaut de la route.
        VITRINE,
        `${PRODUIT}/outlook/icon-64.png`,
        `${PRODUIT}/outlook/icone-absente.png`,
        "https://appsforoffice.microsoft.com/lib/1/hosted/office.js",
      ].map(defautComplement),
    ).toEqual([
      "un complement ne nomme pas la vitrine",
      "un complement ne nomme pas la vitrine",
      "un complement ne nomme pas la vitrine",
      null,
      "page absente du produit",
      null,
    ]);
    expect(adresseDuSignalement(`var REPORT_ENDPOINT = "${VITRINE}/x";`)).toBe(
      `${VITRINE}/x`,
    );
    expect(
      cheminsColles(
        `var A = BASE_URL + "/api/phishing/report";\nvar B = BASE_URL + "/nulle-part";`,
      ).map((c) => [c, existe(c)]),
    ).toEqual([
      ["/api/phishing/report", true],
      ["/nulle-part", false],
    ]);
  });
});

describe("la vitrine suivie d'un chemin", () => {
  it("n'est jamais une page du produit", () => {
    expect(TEXTES.length).toBeGreaterThan(500);
    expect(TEXTES.flatMap((f) => pagesSousLaVitrine(f, lire(f)))).toEqual([]);
  });

  it("est bien lue : avec ou sans schema, et jamais dans une adresse mail", () => {
    const vitrine = VITRINE.replace("https://", "");
    expect(
      pagesSousLaVitrine(
        "essai.tsx",
        `text="Le simple « ${vitrine}/famille » suffit."\n` +
          `// curl ${VITRINE}/api/cron/breaches-refresh\n` +
          `href="mailto:contact@${vitrine}?subject=Demande"\n` +
          `La vitrine a ses pages : ${vitrine}/blog, ${VITRINE}/contact.php.\n` +
          `Les tarifs : \`${vitrine}/tarifs\`.`,
      ),
    ).toEqual([
      "/famille  (essai.tsx:1)",
      "/api/cron/breaches-refresh  (essai.tsx:2)",
      "/tarifs  (essai.tsx:5)",
    ]);
  });
});
