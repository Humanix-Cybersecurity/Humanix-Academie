// SPDX-License-Identifier: AGPL-3.0-or-later
// Ce qu'une écriture en base reçoit ne porte que des noms que son modèle
// connaît.
//
// Le client de base refuse à l'exécution un nom de colonne inconnu
// (« Unknown argument »). Le compilateur, lui, ne vérifie les noms que d'un
// objet écrit sur place. Dès que les données passent par une variable, un
// étalement ou le résultat d'une fonction, un nom en trop lui échappe ; et
// sous un type lâche (`Record<string, unknown>`, `any`, `unknown`), il ne
// voit plus aucun nom. C'est ainsi que l'enregistrement de la marque blanche
// a échoué à chaque fois à partir du 13 juin 2026, sans qu'aucun contrôle ne
// le dise (constat du 2 janvier 2027, cf.
// app/admin/marque-enregistree.test.ts).
//
// Ce test fait lire par le compilateur le type de ce que reçoit chaque
// écriture (`data`, `create`, `update`) et compare les noms qu'il y voit aux
// champs du modèle, lus dans le schéma. Une conversion (`as`) ne cache
// rien : c'est la valeur convertie qui est jugée. Sont lues les sources que
// le projet compile, où qu'elles soient rangées, fichiers de test exclus.
//
// Trois parties :
//   1. les témoins : chaque forme fautive est reconnue, chaque forme saine
//      passe ;
//   2. le dépôt : aucune écriture ne reçoit un nom inconnu, ni un type où le
//      compilateur ne lit pas les noms ;
//   3. le relevé lui-même : il parcourt bien les écritures du dépôt.
//
// Ce test complète le compilateur, il ne le remplace pas : un nom inconnu
// écrit dans un objet que le client de base type (`Prisma.TenantUpdateInput`)
// est refusé par `tsc`, pas ici.
//
// Limites connues. Seule l'écriture est jugée, là où elle est appelée : un
// filtre (`where`), le contenu d'une écriture imbriquée dans une relation,
// une valeur dont le type déclaré ne dit pas tout ne sont pas suivis. Une
// écriture se reconnaît au type de son receveur, un délégué du client de
// base, quel que soit le nom qu'on lui donne ; quand le client a perdu son
// type, à sa forme, `<client>.<modèle>.<méthode>(...)`. Le SQL écrit à la
// main n'est pas lu.

import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";

const RACINE = process.cwd();
const CONFIGURATION = ts.readConfigFile(
  path.join(RACINE, "tsconfig.json"),
  ts.sys.readFile,
).config as { compilerOptions: object; exclude?: string[] };
/** Ce que le projet ne compile pas : ce test ne le lit pas non plus. */
const HORS_PROJET = new Set(CONFIGURATION.exclude ?? []);

/** Les champs de chaque modèle, sous le nom de son délégué (`db.tenant`). */
const CHAMPS = new Map(
  Prisma.dmmf.datamodel.models.map((m): [string, Set<string>] => [
    m.name[0].toLowerCase() + m.name.slice(1),
    new Set(m.fields.map((f) => f.name)),
  ]),
);
const ECRITURES = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
]);
/** Les arguments d'une écriture qui portent des colonnes. */
const DONNEES = new Set(["data", "create", "update"]);
const MOTIF = new RegExp(`\\.(${[...ECRITURES].join("|")})\\(`);

// ---------------------------------------------------------------------------
// Les témoins : un fichier qui n'existe qu'en mémoire, une forme par ligne.
// ---------------------------------------------------------------------------

const ENTETE = [
  `import { db } from "@/lib/db";`,
  `import type { Prisma } from "@prisma/client";`,
  `declare const oui: boolean;`,
  `declare const texte: string | null;`,
  `declare const inconnue: unknown;`,
  `const where = { id: "t" };`,
  `const sansType = { brandingEnabled: oui, hidePoweredBy: oui };`,
  `const morceau = { emailFromName: texte };`,
  `export async function temoins() {`,
];

const TEMOINS: [nom: string, code: string, attendu: string[]][] = [
  // --- Les formes fautives ---
  [
    "un objet au type lâche (la forme du 13 juin 2026)",
    `{ const d: Record<string, unknown> = { brandingEnabled: oui, hidePoweredBy: oui }; await db.tenant.update({ where, data: d }); }`,
    ["type illisible : Record<string, unknown>"],
  ],
  [
    "le même, passé sous son nom court",
    `{ const data: Record<string, unknown> = {}; await db.tenant.update({ where, data }); }`,
    ["type illisible : Record<string, unknown>"],
  ],
  [
    "une valeur any",
    `{ const d: any = {}; await db.tenant.update({ where, data: d }); }`,
    ["type illisible : any"],
  ],
  [
    "une valeur unknown, même convertie vers le type du client",
    `await db.tenant.update({ where, data: inconnue as Prisma.TenantUpdateInput });`,
    ["type illisible : unknown"],
  ],
  [
    "une variable sans type qui porte un nom inconnu",
    `await db.tenant.update({ where, data: sansType });`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "un étalement qui apporte un nom inconnu",
    `await db.tenant.update({ where, data: { brandingEnabled: oui, ...morceau } });`,
    ["nom inconnu : emailFromName"],
  ],
  [
    "le résultat d'une fonction, pour plusieurs lignes",
    `await db.tenant.createMany({ data: [{ name: "n", slug: "s" }].map((l) => ({ ...l, hidePoweredBy: oui })) });`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "une alternative dont une branche porte un nom inconnu",
    `await db.tenant.updateMany({ where: {}, data: oui ? sansType : { brandName: texte } });`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "une alternative de deux types déclarés, dont l'un porte un nom inconnu",
    `{ const d = inconnue as { brandName: string | null } | { brandName: string | null; hidePoweredBy: boolean }; await db.tenant.update({ where, data: d }); }`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "un upsert, côté création",
    `await db.tenant.upsert({ where, create: { name: "n", slug: "s", ...morceau }, update: {} });`,
    ["nom inconnu : emailFromName"],
  ],
  [
    "une conversion posée sur un nom inconnu",
    `await db.tenant.update({ where, data: sansType as Record<string, unknown> });`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "une écriture dans une transaction",
    `await db.$transaction(async (tx) => { await tx.tenant.update({ where, data: sansType }); });`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "le champ d'un autre modèle",
    `{ const d = { brandName: texte }; await db.user.update({ where, data: d }); }`,
    ["nom inconnu : brandName"],
  ],
  [
    "des arguments passés en bloc",
    `{ const a = { where, data: { brandName: texte } }; await db.tenant.update(a); }`,
    ["arguments illisibles : les écrire sur place"],
  ],
  [
    "un délégué rangé dans une variable",
    `{ const espaces = db.tenant; await espaces.update({ where, data: sansType }); }`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "un paramètre de type, qui ne dit pas les noms qu'il recevra",
    `{ const ecrire = <T extends { brandName: string | null }>(d: T) => db.tenant.update({ where, data: d }); await ecrire({ brandName: texte, hidePoweredBy: oui }); }`,
    ["type illisible : T"],
  ],
  [
    "plusieurs lignes dont la seconde porte un nom inconnu",
    `{ const lignes = [{ name: "n", slug: "s" }, { name: "n", slug: "s", hidePoweredBy: oui }] as const; await db.tenant.createMany({ data: lignes as never }); }`,
    ["nom inconnu : hidePoweredBy"],
  ],
  [
    "un client de base qui a perdu son type",
    `{ const client: any = db; await client.tenant.update({ where, data: { brandName: texte } }); }`,
    ["client de base sans type : écriture illisible"],
  ],
  // --- Les formes saines ---
  [
    "un objet écrit sur place",
    `await db.tenant.update({ where, data: { brandName: texte, brandHidePoweredBy: oui } });`,
    [],
  ],
  [
    "une variable typée par le client de base",
    `{ const d: Prisma.TenantUpdateInput = { brandingEnabled: oui, brandHidePoweredBy: oui }; await db.tenant.update({ where, data: d }); }`,
    [],
  ],
  [
    "une variable typée par le client de base, clé étrangère comprise",
    `{ const d: Prisma.TenantUncheckedUpdateInput = { parentTenantId: texte }; await db.tenant.update({ where, data: d }); }`,
    [],
  ],
  [
    "une variable sans type aux noms connus",
    `{ const d = { brandName: texte }; await db.tenant.update({ where, data: d }); }`,
    [],
  ],
  [
    "une conversion posée sur un type précis aux noms connus",
    `{ const d: { brandName: string | null } = { brandName: texte }; await db.tenant.update({ where, data: d as Record<string, unknown> }); }`,
    [],
  ],
  [
    "une relation",
    `await db.tenant.update({ where, data: { users: { deleteMany: {} } } });`,
    [],
  ],
  [
    "un upsert sans mise à jour",
    `await db.tenant.upsert({ where, create: { name: "n", slug: "s" }, update: {} });`,
    [],
  ],
];

// Ce qui ressemble à une écriture en base sans en être une : un objet typé
// qui n'est pas le client de base, et qui porte le nom d'un modèle. Il n'est
// ni compté ni jugé.
const AILLEURS = [
  `{ const ailleurs = { tenant: { update: (a: { data: object }) => a } }; ailleurs.tenant.update({ data: { hidePoweredBy: oui } }); }`,
];

const FICHIER_TEMOIN = path.join(
  RACINE,
  "lib",
  "__temoins-ecritures-en-base.ts",
);
const TEXTE_TEMOIN = [
  ...ENTETE,
  ...TEMOINS.map(([, code]) => code),
  ...AILLEURS,
  "}",
].join("\n");
/** La ligne du fichier témoin qui porte le témoin de rang donné. */
const ligneDuTemoin = (rang: number) => ENTETE.length + rang + 1;

// ---------------------------------------------------------------------------
// Le relevé.
// ---------------------------------------------------------------------------

type Constat = { fichier: string; ligne: number; constat: string };
type Releve = { ecritures: number; constats: Constat[] };

/** Les sources du projet, fichiers de test exclus. */
function sources(dossier: string = RACINE): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    if (nom === "node_modules" || nom.startsWith(".")) return [];
    if (dossier === RACINE && HORS_PROJET.has(nom)) return [];
    const chemin = path.join(dossier, nom);
    // Un lien dont la cible manque (contenu optionnel absent) ne compte pas.
    const etat = statSync(chemin, { throwIfNoEntry: false });
    if (!etat) return [];
    if (etat.isDirectory()) {
      // Un dossier lié n'est pas descendu : un lien peut boucler.
      return lstatSync(chemin).isSymbolicLink() ? [] : sources(chemin);
    }
    return /\.tsx?$/.test(nom) && !/\.(test|spec)\.tsx?$/.test(nom)
      ? [chemin]
      : [];
  });
}

/**
 * Ce que le programme doit lire : les sources où une écriture peut se
 * trouver, et les déclarations d'ambiance du projet (session, globales),
 * sans lesquelles un type que le projet étend se lirait `any`.
 */
function aLire(): { ecrivent: string[]; declarations: string[] } {
  const toutes = sources();
  return {
    ecrivent: toutes.filter(
      (f) => !f.endsWith(".d.ts") && MOTIF.test(readFileSync(f, "utf8")),
    ),
    declarations: toutes.filter((f) => f.endsWith(".d.ts")),
  };
}

/**
 * Le client de base généré garde une copie du schéma dont il vient. Quand
 * elle n'est plus celle du dépôt, les noms qu'il connaît sont en retard, et
 * ce test comme `tsc` jugent contre un modèle périmé.
 */
function clientEnRetard(): boolean {
  const lire = (...chemin: string[]) => {
    try {
      return readFileSync(path.join(RACINE, ...chemin), "utf8");
    } catch {
      return null;
    }
  };
  const genere = lire("node_modules", ".prisma", "client", "schema.prisma");
  return genere !== null && genere !== lire("prisma", "schema.prisma");
}

function compiler(racines: string[]): ts.Program {
  const options = {
    ...ts.convertCompilerOptionsFromJson(CONFIGURATION.compilerOptions, RACINE)
      .options,
    noEmit: true,
    incremental: false,
  };
  const hote = ts.createCompilerHost(options, true);
  const lireSource = hote.getSourceFile.bind(hote);
  const existe = hote.fileExists.bind(hote);
  const lireTexte = hote.readFile.bind(hote);
  hote.getSourceFile = (nom, version, ...reste) =>
    nom === FICHIER_TEMOIN
      ? ts.createSourceFile(nom, TEXTE_TEMOIN, version, true)
      : lireSource(nom, version, ...reste);
  hote.fileExists = (nom) => nom === FICHIER_TEMOIN || existe(nom);
  hote.readFile = (nom) =>
    nom === FICHIER_TEMOIN ? TEXTE_TEMOIN : lireTexte(nom);
  return ts.createProgram({
    rootNames: [...racines, FICHIER_TEMOIN],
    options,
    host: hote,
  });
}

/** La valeur sous ses conversions et ses parenthèses. */
function nue(expression: ts.Expression): ts.Expression {
  let e = expression;
  while (
    ts.isAsExpression(e) ||
    ts.isTypeAssertionExpression(e) ||
    ts.isSatisfiesExpression(e) ||
    ts.isParenthesizedExpression(e) ||
    ts.isNonNullExpression(e)
  ) {
    e = e.expression;
  }
  return e;
}

function relever(programme: ts.Program, fichiers: string[]): Releve {
  const juge = programme.getTypeChecker();
  const constats: Constat[] = [];
  let ecritures = 0;

  const parties = (t: ts.Type) => (t.isUnion() ? t.types : [t]);
  // Plusieurs lignes d'un coup (createMany) : chaque ligne est jugée.
  const lignesDe = (t: ts.Type) =>
    juge.isArrayType(t) || juge.isTupleType(t)
      ? juge.getTypeArguments(t as ts.TypeReference)
      : [t];

  /** Ce que le compilateur lit du type reçu, comparé aux champs du modèle. */
  function juger(recu: ts.Type, champs: Set<string>): string[] {
    const dits = new Set<string>();
    for (const partie of parties(recu).flatMap(lignesDe).flatMap(parties)) {
      if (partie.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) continue;
      const vu = juge.getApparentType(partie);
      // Un paramètre de type ne dit pas les noms de ce qu'il recevra : sa
      // contrainte n'interdit pas les noms en plus.
      const illisible =
        partie.flags &
          (ts.TypeFlags.Any |
            ts.TypeFlags.Unknown |
            ts.TypeFlags.NonPrimitive |
            ts.TypeFlags.Instantiable) ||
        juge.getIndexInfosOfType(vu).length > 0;
      if (illisible) {
        dits.add(`type illisible : ${juge.typeToString(partie)}`);
        continue;
      }
      for (const propriete of juge.getPropertiesOfType(vu)) {
        if (!champs.has(propriete.name)) {
          dits.add(`nom inconnu : ${propriete.name}`);
        }
      }
    }
    return [...dits];
  }

  for (const fichier of fichiers) {
    const source = programme.getSourceFile(fichier);
    if (!source) throw new Error(`source absente du programme : ${fichier}`);
    const noter = (noeud: ts.Node, constat: string) =>
      constats.push({
        fichier: path.relative(RACINE, fichier),
        ligne:
          source.getLineAndCharacterOfPosition(noeud.getStart(source)).line + 1,
        constat,
      });

    /**
     * Le modèle qu'écrit cet appel, ou null. Une écriture se reconnaît au
     * type de son receveur : un délégué du client de base, quel que soit le
     * nom qu'on lui donne. Un objet typé qui porte le nom d'un modèle sans
     * en être le délégué n'écrit pas en base. Un receveur sans type ne dit
     * plus rien : il se reconnaît à sa forme, et il est signalé.
     */
    const modeleEcrit = (appel: ts.CallExpression): string | null => {
      const appele = appel.expression;
      if (
        !ts.isPropertyAccessExpression(appele) ||
        !ECRITURES.has(appele.name.text)
      ) {
        return null;
      }
      const receveur = juge.getTypeAtLocation(appele.expression);
      if (receveur.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
        const nomme = appele.expression;
        if (
          !ts.isPropertyAccessExpression(nomme) ||
          !CHAMPS.has(nomme.name.text)
        ) {
          return null;
        }
        noter(appel, "client de base sans type : écriture illisible");
        return nomme.name.text;
      }
      const nom = /^(\w+)Delegate$/.exec(receveur.symbol?.name ?? "")?.[1];
      const modele = nom ? nom[0].toLowerCase() + nom.slice(1) : "";
      return CHAMPS.has(modele) ? modele : null;
    };

    const visiter = (noeud: ts.Node) => {
      const modele = ts.isCallExpression(noeud) ? modeleEcrit(noeud) : null;
      if (modele !== null && ts.isCallExpression(noeud)) {
        ecritures += 1;
        const champs = CHAMPS.get(modele)!;
        const [premier] = noeud.arguments;
        if (
          !premier ||
          !ts.isObjectLiteralExpression(premier) ||
          premier.properties.some(ts.isSpreadAssignment)
        ) {
          noter(noeud, "arguments illisibles : les écrire sur place");
        } else {
          for (const p of premier.properties) {
            if (ts.isShorthandPropertyAssignment(p)) {
              if (!DONNEES.has(p.name.text)) continue;
              const symbole = juge.getShorthandAssignmentValueSymbol(p);
              const recu = symbole
                ? juge.getTypeOfSymbolAtLocation(symbole, p.name)
                : juge.getTypeAtLocation(p.name);
              for (const dit of juger(recu, champs)) {
                noter(p, `[${p.name.text}] ${dit}`);
              }
            } else if (
              ts.isPropertyAssignment(p) &&
              (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
              DONNEES.has(p.name.text)
            ) {
              const recu = juge.getTypeAtLocation(nue(p.initializer));
              for (const dit of juger(recu, champs)) {
                noter(p, `[${p.name.text}] ${dit}`);
              }
            }
          }
        }
      }
      ts.forEachChild(noeud, visiter);
    };
    visiter(source);
  }
  return { ecritures, constats };
}

// ---------------------------------------------------------------------------

let lus: string[];
let duDepot: Releve;
let desTemoins: Releve;

beforeAll(() => {
  const { ecrivent, declarations } = aLire();
  const programme = compiler([...ecrivent, ...declarations]);
  lus = ecrivent;
  duDepot = relever(programme, ecrivent);
  desTemoins = relever(programme, [FICHIER_TEMOIN]);
}, 300_000);

describe("les témoins", () => {
  it.each(TEMOINS.map(([nom, , attendu], rang) => [nom, rang, attendu]))(
    "%s",
    (_nom, rang, attendu) => {
      const dits = desTemoins.constats
        .filter((c) => c.ligne === ligneDuTemoin(rang as number))
        .map((c) => c.constat.replace(/^\[\w+\] /, ""));
      expect(dits).toEqual(attendu);
    },
  );

  it("chaque témoin est une écriture, et rien d'autre n'est compté ni relevé", () => {
    expect(AILLEURS.length).toBeGreaterThanOrEqual(1);
    expect(desTemoins.ecritures).toBe(TEMOINS.length);
    const lignes = TEMOINS.map((_t, rang) => ligneDuTemoin(rang));
    expect(
      desTemoins.constats.filter((c) => !lignes.includes(c.ligne)),
    ).toEqual([]);
  });

  it("compte des formes fautives et des formes saines", () => {
    const fautives = TEMOINS.filter(([, , attendu]) => attendu.length > 0);
    expect(fautives.length).toBeGreaterThanOrEqual(10);
    expect(TEMOINS.length - fautives.length).toBeGreaterThanOrEqual(5);
  });
});

describe("les écritures du dépôt", () => {
  it("ne reçoivent ni nom inconnu ni type illisible", () => {
    const quoiFaire = clientEnRetard()
      ? "Le client de base généré n'est plus celui du schéma : lancer `npx prisma generate`, puis relire ces constats."
      : "Nommer les colonnes du modèle, ou typer l'objet par le client de base (Prisma.<Modèle>UpdateInput).";
    expect(
      duDepot.constats.map((c) => `${c.fichier}:${c.ligne} ${c.constat}`),
      quoiFaire,
    ).toEqual([]);
  });

  it("sont bien parcourues (au moins 300)", () => {
    expect(duDepot.ecritures).toBeGreaterThanOrEqual(300);
  });

  it("sont lues dans les sources, pas dans les fichiers de test", () => {
    // Un test est libre d'écrire un nom inconnu exprès.
    expect(lus.length).toBeGreaterThanOrEqual(100);
    expect(lus.filter((f) => /\.(test|spec)\.tsx?$/.test(f))).toEqual([]);
  });

  it("connaît les modèles du schéma (au moins 60)", () => {
    expect(CHAMPS.size).toBeGreaterThanOrEqual(60);
    expect(CHAMPS.get("tenant")).toContain("brandHidePoweredBy");
    expect(CHAMPS.get("tenant")).not.toContain("hidePoweredBy");
  });
});
