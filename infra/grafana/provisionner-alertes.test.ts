// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les règles d'alerte 8 et suivantes existent en deux exemplaires : la liste
// REGLES de provisionner-alertes.py, que Grafana reçoit, et leur fiche dans
// docs/ALERTES-GRAFANA.md, qu'on ouvre quand une alerte sonne. Rien ne les
// tenait sur les mêmes valeurs.
//
// La règle 19 dépend en plus d'un texte. Elle ne lit pas un label posé par
// Vector : elle cherche les deux lignes que scripts/archive-audit-logs.sh
// écrit quand il a réussi. Qu'on reformule l'une d'elles, et la règle sonne
// chaque nuit sur une archive saine ; qu'une ligne d'échec se mette à leur
// ressembler, et elle se tait pendant que la purge avance. Le script est donc
// exécuté pour de bon, avec bash, dans un bac à sable où psql, aws, age, gzip
// et sha256sum sont des doublures, et ce qu'il écrit est passé au motif de la
// règle.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Script } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";

const RACINE = resolve(import.meta.dirname, "../..");
const PROVISIONNEMENT = resolve(import.meta.dirname, "provisionner-alertes.py");
const ARCHIVE = join(RACINE, "scripts/archive-audit-logs.sh");

const SOURCE_PROVISIONNEMENT = readFileSync(PROVISIONNEMENT, "utf8");
const SOURCE_ARCHIVE = readFileSync(ARCHIVE, "utf8");
const GUIDE = readFileSync(join(RACINE, "docs/ALERTES-GRAFANA.md"), "utf8");
const CRONTAB = readFileSync(join(RACINE, "infra/cron/crontab.prod"), "utf8");
const VECTOR = readFileSync(join(RACINE, "infra/vector/vector.yaml"), "utf8");

const BASH_DISPONIBLE = spawnSync("bash", ["-c", "exit 0"]).status === 0;
const PYTHON_DISPONIBLE =
  spawnSync("python3", [
    "-c",
    "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)",
  ]).status === 0;

// --- La liste REGLES, lue dans le script Python ------------------------

type Regle = {
  n: number;
  source: string;
  expr: string;
  op: string;
  seuil: string;
  pendant: string;
  intervalle: string;
  sansDonnee: string;
  severite: string;
};

// Une chaîne Python simple, entre apostrophes ou entre guillemets, sans barre
// oblique inverse. Toute autre forme arrête la lecture au lieu d'être lue de
// travers : l'épreuve « ce que le navigateur reçoit » compare de toute façon
// cette lecture à celle de Python.
function chaine(bloc: string, cle: string): string {
  const lu = new RegExp(
    `"${cle}": (?:'([^'\\\\\\n]*)'|"([^"\\\\\\n]*)")[,\\n]`,
  ).exec(bloc);
  const valeur = lu?.[1] ?? lu?.[2];
  if (valeur === undefined)
    throw new Error(`champ « ${cle} » illisible dans la règle :\n${bloc}`);
  return valeur;
}

function nombre(bloc: string, cle: string): string {
  const lu = new RegExp(`"${cle}": (\\d+(?:\\.\\d+)?),`).exec(bloc);
  if (!lu?.[1])
    throw new Error(`champ « ${cle} » illisible dans la règle :\n${bloc}`);
  return lu[1];
}

function lireRegles(source: string): Regle[] {
  const liste = /^REGLES: list\[dict\] = \[\n([\s\S]*?)^\]$/m.exec(source)?.[1];
  if (liste === undefined)
    throw new Error("liste REGLES introuvable dans provisionner-alertes.py");
  return liste
    .split(/^ {4}\},\n/m)
    .filter((bloc) => bloc.trim() !== "")
    .map((bloc) => ({
      n: Number(nombre(bloc, "n")),
      source: chaine(bloc, "source"),
      expr: chaine(bloc, "expr"),
      op: chaine(bloc, "op"),
      seuil: nombre(bloc, "seuil"),
      pendant: chaine(bloc, "pendant"),
      intervalle: chaine(bloc, "intervalle"),
      sansDonnee: chaine(bloc, "sans_donnee"),
      severite: chaine(bloc, "severite"),
    }));
}

const REGLES = lireRegles(SOURCE_PROVISIONNEMENT);

function regle(n: number): Regle {
  const trouvee = REGLES.find((r) => r.n === n);
  if (!trouvee) throw new Error(`règle ${n} absente de la liste REGLES`);
  return trouvee;
}

// --- Les fiches du guide ------------------------------------------------

const CONDITION: Record<string, string> = { gt: "IS ABOVE", lt: "IS BELOW" };
const LANGAGE: Record<string, string> = { loki: "logql", prometheus: "promql" };

function fiche(n: number): string | undefined {
  const titre = new RegExp(`^## Règle ${n} — .*$`, "m").exec(GUIDE);
  if (!titre) return undefined;
  const suite = GUIDE.slice(titre.index + titre[0].length);
  const fin = suite.search(/^## /m);
  return fin === -1 ? suite : suite.slice(0, fin);
}

function cellule(texte: string, nom: string): string | undefined {
  return new RegExp(`^\\|\\s*\\**${nom}\\**\\s*\\|\\s*(.*?)\\s*\\|$`, "m").exec(
    texte,
  )?.[1];
}

// « 8 à 13, 15, 17 et 19 » : les numéros, plages dépliées.
function numeros(liste: string): number[] {
  return liste.split(/,| et /).flatMap((morceau) => {
    const plage = /^\s*(\d+) à (\d+)\s*$/.exec(morceau);
    if (!plage) return [Number(morceau.trim())];
    const debut = Number(plage[1]);
    return Array.from(
      { length: Number(plage[2]) - debut + 1 },
      (_, i) => debut + i,
    );
  });
}

describe("règles d'alerte : la liste du script", () => {
  it("se lit en entier, une règle par numéro", () => {
    const annoncees = SOURCE_PROVISIONNEMENT.match(/^ {8}"n": \d+,$/gm) ?? [];

    expect(REGLES.length).toBeGreaterThan(0);
    expect(REGLES).toHaveLength(annoncees.length);
    expect(new Set(REGLES.map((r) => r.n)).size).toBe(REGLES.length);
  });

  // Quand plus aucune ligne ne correspond, Loki ne renvoie pas 0 : il ne
  // renvoie rien. Une règle « moins de tant » sur un comptage de lignes ne
  // franchit donc jamais son seuil ; seule l'absence de données la déclenche.
  it("une règle Loki qui attend un minimum alerte sur l'absence de données", () => {
    const minimums = REGLES.filter((r) => r.source === "loki" && r.op === "lt");

    expect(minimums.map((r) => r.n)).toContain(19);
    for (const r of minimums)
      expect(`${r.n} : ${r.sansDonnee}`).toBe(`${r.n} : Alerting`);
  });
});

describe("règles d'alerte : le script et le guide disent la même chose", () => {
  it.each(REGLES)("la règle $n a sa fiche, aux mêmes valeurs", (r) => {
    const texte = fiche(r.n);
    expect(
      texte,
      `fiche « ## Règle ${r.n} — … » absente du guide`,
    ).toBeDefined();
    if (texte === undefined) return;

    const requete = /```(\w+)\n([\s\S]*?)\n```/.exec(texte);
    expect(requete?.[1]).toBe(LANGAGE[r.source]);
    expect(requete?.[2]?.trim()).toBe(r.expr);

    // Le script pose toujours une requête instantanée : en « Range », une
    // règle qui attend un minimum reste muette (cf. le guide, règle 5).
    expect(cellule(texte, "Type de requête")).toContain("`Instant`");
    expect(cellule(texte, "Condition")).toBe(
      `\`${CONDITION[r.op]} ${r.seuil}\``,
    );
    expect(cellule(texte, "Évaluation")).toBe(
      `toutes les \`${r.intervalle}\`, pendant \`${r.pendant}\``,
    );
    expect(cellule(texte, "Si aucune donnée")).toBe(`**\`${r.sansDonnee}\`**`);
    // La fiche peut ajouter un second palier à poser à la main (règle 12) :
    // la sévérité du script vient en premier.
    expect(cellule(texte, "Sévérité")).toMatch(
      new RegExp(`^\`${r.severite}\`( ;|$)`),
    );
  });

  it("chaque fiche à partir de la première règle du script a sa règle dans la liste", () => {
    const premiere = Math.min(...REGLES.map((r) => r.n));
    const fiches = [...GUIDE.matchAll(/^## Règle (\d+) — /gm)]
      .map((titre) => Number(titre[1]))
      .filter((n) => n >= premiere);

    expect(fiches).toEqual(REGLES.map((r) => r.n));
  });

  // La sévérité choisit la route : un avertissement se rappelle une fois par
  // jour, une règle critique toutes les dix minutes. Le guide nomme les deux
  // familles ; une règle rangée dans la mauvaise réveillerait pour rien, ou
  // laisserait dormir.
  it("la section « Acheminement » range chaque règle dans la famille de sa sévérité", () => {
    const avertissements = /les\s+avertissements \(règles ([^)]+)\)/.exec(
      GUIDE,
    );
    const critiques = /Les\s+critiques \(([^)]+)\)/.exec(GUIDE);
    const deSeverite = (s: string) =>
      REGLES.filter((r) => r.severite === s).map((r) => r.n);

    expect(numeros(avertissements?.[1] ?? "")).toEqual(deSeverite("warning"));
    expect(numeros(critiques?.[1] ?? "")).toEqual(deSeverite("critical"));
  });
});

// --- La règle 19 et le script d'archive ---------------------------------

const LECTURE_19 =
  /^sum\(count_over_time\(\{source="([^"]+)", fichier="([^"]+)"\} \|~ "([^"\\]+)" \[(\d+)h\]\)\)$/.exec(
    regle(19).expr,
  );
const SOURCE_19 = LECTURE_19?.[1] ?? "";
const FICHIER_19 = LECTURE_19?.[2] ?? "";
// Le motif est une alternative de mots simples : il se lit de la même façon
// par Loki (RE2) et par JavaScript.
const MOTIF_19 = new RegExp(LECTURE_19?.[3] ?? "(?!)");
const FENETRE_19 = Number(LECTURE_19?.[4]);

describe("règle 19 : ce qu'elle lit existe", () => {
  it("la requête a la forme attendue : un fichier, un motif, une fenêtre", () => {
    expect(LECTURE_19, regle(19).expr).not.toBeNull();
  });

  // Un passage par nuit, et 25 heures entre deux passages la nuit du retour à
  // l'heure d'hiver : en dessous, cette nuit-là sonnerait sur une archive
  // passée à l'heure.
  it("la fenêtre dépasse 25 heures", () => {
    expect(FENETRE_19).toBeGreaterThan(25);
  });

  // La crontab lance le script sans option : un passage à blanc (--dry-run)
  // écrirait les mêmes lignes de réussite sans rien déposer.
  it("le journal que la crontab écrit est celui que Vector envoie, sous ce nom", () => {
    const journal =
      /^[^#\n]*scripts\/archive-audit-logs\.sh >> (\S+)/m.exec(CRONTAB)?.[1] ??
      "";

    expect(journal).not.toBe("");
    expect(basename(journal)).toBe(FICHIER_19);
    expect(VECTOR.split("\n").map((ligne) => ligne.trim())).toContain(
      `- ${journal}`,
    );
    expect(VECTOR).toContain(`source: ${SOURCE_19}\n`);
    expect(VECTOR).toContain('fichier: "{{ fichier }}"\n');
  });

  it("le script d'archive n'annonce la réussite qu'à deux endroits, hors de la boucle des mois", () => {
    const lignes = SOURCE_ARCHIVE.split("\n");
    const reussites = lignes
      .map((ligne, i) => ({ ligne, suivante: lignes[i + 1] ?? "" }))
      .filter(({ ligne }) => /^\s*log "/.test(ligne) && MOTIF_19.test(ligne));

    expect(reussites.map(({ ligne }) => ligne.trim())).toHaveLength(2);
    // La nuit sans objet : le script sort aussitôt, en réussite.
    expect(reussites[0]?.suivante.trim()).toBe("exit 0");
    // Le bilan : au premier niveau, donc après la boucle, que tout échec
    // quitte avant d'y arriver.
    expect(reussites[1]?.ligne.startsWith("log ")).toBe(true);
    expect(SOURCE_ARCHIVE).toMatch(/^set -euo pipefail$/m);
  });

  it("aucun message d'échec du script ne ressemble à une réussite", () => {
    const echecs = [
      ...SOURCE_ARCHIVE.matchAll(/\bdie "([^"]*)"/g),
      ...SOURCE_ARCHIVE.matchAll(/:\?([^}]*)\}/g),
    ].map((lu) => lu[1] ?? "");

    expect(echecs.length).toBeGreaterThan(5);
    expect(echecs.filter((message) => MOTIF_19.test(message))).toEqual([]);
  });
});

// Ce que le script appelle dans les nuits jouées ici. cat ne sert qu'aux
// doublures.
const OUTILS_SUPPOSES = ["bash", "cat", "date", "mktemp", "rm", "tr"];

// Les doublures sont écrites sans la forme dollar-accolade, que String.raw
// prendrait pour une interpolation.
//
// psql répond d'après le numéro de l'appel : le contenu de psql.<n> s'il
// existe, un échec si psql.<n>.echec existe, rien sinon.
const DOUBLURE_PSQL = String.raw`#!/bin/sh
n=$(cat "$BAC/psql.appels" 2>/dev/null || echo 0)
n=$((n + 1))
echo "$n" > "$BAC/psql.appels"
[ -f "$BAC/psql.$n.echec" ] && exit 1
[ -f "$BAC/psql.$n" ] && cat "$BAC/psql.$n"
exit 0
`;

// aws ne reçoit ici qu'une question : ce mois est-il déjà au seau ? Le vrai
// client sort en 254 quand l'objet n'existe pas.
const DOUBLURE_AWS = String.raw`#!/bin/sh
echo "$*" >> "$BAC/aws.appels"
case "$*" in
  *head-object*)
    [ -f "$BAC/mois-au-seau" ] && exit 0
    exit 254
    ;;
esac
echo "aws $*" >> "$BAC/appels-imprevus"
exit 0
`;

// age, gzip et sha256sum ne sont jamais atteints : rien n'est exporté.
function doublureImprevue(nom: string): string {
  return `#!/bin/sh\necho "${nom} $*" >> "$BAC/appels-imprevus"\nexit 0\n`;
}

type Nuit = {
  /** Faux : ni seau, ni clé, ni identifiants, comme un hôte sans archive.env. */
  configuree?: boolean;
  /** Réponses de psql, dans l'ordre des appels ; null pour un échec. */
  base?: (string | null)[];
  /** Vrai si le mois demandé est déjà au seau. */
  moisAuSeau?: boolean;
};

const bacs: string[] = [];

afterEach(() => {
  for (const bac of bacs.splice(0))
    rmSync(bac, { recursive: true, force: true });
});

function passer(nuit: Nuit) {
  const bac = mkdtempSync(join(tmpdir(), "hx-alerte-archive-"));
  bacs.push(bac);
  const bin = join(bac, "bin");
  mkdirSync(bin);

  for (const outil of OUTILS_SUPPOSES) {
    const trouve = spawnSync("sh", ["-c", `command -v ${outil}`])
      .stdout.toString()
      .trim();
    if (!trouve)
      throw new Error(`outil supposé introuvable sur ce poste : ${outil}`);
    symlinkSync(trouve, join(bin, outil));
  }
  const doublures: Record<string, string> = {
    psql: DOUBLURE_PSQL,
    aws: DOUBLURE_AWS,
    age: doublureImprevue("age"),
    gzip: doublureImprevue("gzip"),
    sha256sum: doublureImprevue("sha256sum"),
  };
  for (const [nom, contenu] of Object.entries(doublures)) {
    writeFileSync(join(bin, nom), contenu);
    chmodSync(join(bin, nom), 0o755);
  }

  (nuit.base ?? []).forEach((reponse, i) => {
    if (reponse === null) writeFileSync(join(bac, `psql.${i + 1}.echec`), "");
    else writeFileSync(join(bac, `psql.${i + 1}`), reponse);
  });
  if (nuit.moisAuSeau) writeFileSync(join(bac, "mois-au-seau"), "");

  // Rien de l'environnement du poste : ni un réglage fait ailleurs, ni de
  // vraies clés. Le fichier de configuration désigné n'existe pas.
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    PATH: bin,
    BAC: bac,
    TMPDIR: bac,
    HOME: bac,
    ARCHIVE_ENV_FILE: join(bac, "absent.env"),
  };
  if (nuit.configuree !== false) {
    env.ARCHIVE_AGE_RECIPIENT = "age1doublure";
    env.ARCHIVE_S3_BUCKET = "bac-d-essai";
    env.AWS_ACCESS_KEY_ID = "doublure";
    env.AWS_SECRET_ACCESS_KEY = "doublure";
  }

  const r = spawnSync("bash", [ARCHIVE], { cwd: bac, env, encoding: "utf8" });
  // La crontab envoie les deux sorties dans le même journal (2>&1).
  const journal = `${r.stdout}${r.stderr}`.split("\n").filter(Boolean);
  return {
    code: r.status,
    journal,
    reussites: journal.filter((ligne) => MOTIF_19.test(ligne)),
    appelsBase: existsSync(join(bac, "psql.appels"))
      ? Number(readFileSync(join(bac, "psql.appels"), "utf8"))
      : 0,
    appelsSeau: existsSync(join(bac, "aws.appels"))
      ? readFileSync(join(bac, "aws.appels"), "utf8")
          .split("\n")
          .filter(Boolean).length
      : 0,
    imprevus: existsSync(join(bac, "appels-imprevus"))
      ? readFileSync(join(bac, "appels-imprevus"), "utf8")
      : "",
  };
}

// Chaque épreuve lance bash : large délai pour un poste chargé.
describe.skipIf(!BASH_DISPONIBLE)(
  "règle 19 : une nuit réussie écrit la ligne attendue, une nuit manquée non",
  { timeout: 30_000 },
  () => {
    it("aucun mois à archiver : une ligne de réussite", () => {
      const r = passer({ base: [""] });

      expect(r.code).toBe(0);
      expect(r.reussites).toHaveLength(1);
      // Le script sort aussitôt : sa ligne de réussite est la dernière.
      expect(r.journal.at(-1)).toBe(r.reussites[0]);
      expect(r.appelsBase).toBe(1);
      // Le seau n'a pas été interrogé : cette ligne dit que le script passe
      // et que la base répond, rien du dépôt. La fiche de la règle le dit.
      expect(r.appelsSeau).toBe(0);
      expect(r.imprevus).toBe("");
    });

    it("un mois déjà au seau : une ligne de réussite, le bilan", () => {
      const r = passer({ base: ["2026-05\n"], moisAuSeau: true });

      expect(r.code).toBe(0);
      expect(r.reussites).toHaveLength(1);
      // Le bilan compte ce que la nuit a fait : rien de créé, un mois déjà là.
      expect(r.reussites[0]).toContain(
        "0 archive(s) creee(s), 1 deja presente(s).",
      );
      expect(r.appelsSeau).toBe(1);
      expect(r.imprevus).toBe("");
    });

    it("la base ne répond pas : aucune ligne de réussite", () => {
      const r = passer({ base: [null] });

      expect(r.code).toBe(2);
      expect(r.journal.join("\n")).toContain("ERREUR : export impossible");
      expect(r.reussites).toEqual([]);
    });

    it("la base lâche au milieu d'un mois à archiver : aucune ligne de réussite", () => {
      const r = passer({ base: ["2026-05\n", null] });

      expect(r.code).toBe(2);
      expect(r.journal.join("\n")).toContain(
        "ERREUR : comptage impossible pour 2026-05",
      );
      expect(r.reussites).toEqual([]);
      expect(r.imprevus).toBe("");
    });

    it("un hôte sans configuration : aucune ligne de réussite", () => {
      const r = passer({ configuree: false });

      expect(r.code).not.toBe(0);
      expect(r.journal.join("\n")).toContain("non defini");
      expect(r.reussites).toEqual([]);
    });
  },
);

// --- Ce que le navigateur reçoit -----------------------------------------
//
// Cockpit n'offre pas de jeton : les règles se posent en collant dans la
// console de Grafana le script que --console imprime. C'est donc ce texte-là
// qui fait foi.

type Charge = {
  uid: string;
  ruleGroup: string;
  for: string;
  noDataState: string;
  labels: { severity: string };
  data: {
    datasourceUid: string;
    model: {
      expr?: string;
      instant?: boolean;
      conditions?: { evaluator: { type: string; params: number[] } }[];
    };
  }[];
};

// « 30m », « 1h » : en secondes, comme l'API les attend pour un groupe.
function secondes(duree: string): number {
  const unites: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return Number(duree.slice(0, -1)) * (unites[duree.slice(-1)] ?? NaN);
}

function groupe(r: Regle): [string, number] {
  return [`humanix-${r.intervalle}`, secondes(r.intervalle)];
}

// Le script est lancé pour de bon. Les deux variables qu'il lit sont retirées
// de l'environnement hérité (une valeur undefined n'est pas transmise) : une
// épreuve ne doit jamais pouvoir atteindre le Grafana de la personne qui la
// lance.
function provisionner(
  options: string[],
  environnement: { GRAFANA_URL?: string; GRAFANA_TOKEN?: string } = {},
) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GRAFANA_URL: undefined,
    GRAFANA_TOKEN: undefined,
    ...environnement,
  };
  const r = spawnSync("python3", [PROVISIONNEMENT, ...options], {
    encoding: "utf8",
    env,
  });
  return { code: r.status, sortie: r.stdout, erreur: r.stderr };
}

function scriptDeConsole(...options: string[]) {
  const r = provisionner(["--console", ...options]);
  const lire = (nom: string): unknown =>
    JSON.parse(
      new RegExp(`^\\s*const ${nom} = (\\[.*\\]);$`, "m").exec(r.sortie)?.[1] ??
        "null",
    );
  return {
    code: r.code,
    texte: r.sortie,
    regles: lire("regles") as Charge[],
    groupes: lire("groupes") as [string, number][],
  };
}

describe.skipIf(!PYTHON_DISPONIBLE)(
  "règles d'alerte : ce que le navigateur reçoit",
  { timeout: 30_000 },
  () => {
    it("le script à coller se lit, et porte chaque règle de la liste avec ses valeurs", () => {
      const r = scriptDeConsole();

      expect(r.code).toBe(0);
      expect(() => new Script(r.texte)).not.toThrow();
      expect(r.regles.map((c) => c.uid)).toEqual(
        REGLES.map((attendue) => `humanix-regle-${attendue.n}`),
      );
      for (const [i, attendue] of REGLES.entries()) {
        const charge = r.regles[i];
        expect(charge).toMatchObject({
          ruleGroup: `humanix-${attendue.intervalle}`,
          for: attendue.pendant,
          noDataState: attendue.sansDonnee,
          labels: { severity: attendue.severite },
        });
        expect(charge?.data[0]?.model).toMatchObject({
          expr: attendue.expr,
          instant: true,
        });
        expect(charge?.data[2]?.model.conditions?.[0]?.evaluator).toEqual({
          type: attendue.op,
          params: [Number(attendue.seuil)],
        });
      }
      // L'intervalle se règle par groupe : un groupe par intervalle, une fois.
      expect(r.groupes).toEqual(
        [...new Map(REGLES.map(groupe))].sort(([a], [b]) => (a < b ? -1 : 1)),
      );
    });

    it("--seulement 19 ne porte que la règle 19 et son groupe", () => {
      const r = scriptDeConsole("--seulement", "19");

      expect(r.code).toBe(0);
      expect(() => new Script(r.texte)).not.toThrow();
      expect(r.regles.map((c) => c.uid)).toEqual(["humanix-regle-19"]);
      expect(r.regles[0]?.data[0]?.datasourceUid).toBe("__LOKI__");
      expect(r.groupes).toEqual([groupe(regle(19))]);
    });
  },
);

// --- Le choix des règles ---------------------------------------------------
//
// --seulement désigne des règles par leur numéro. Sans refus, un numéro que le
// script ne connaît pas donne un script sans règle, imprimé sans erreur : collé
// dans la console de Grafana, il ne pose rien et ne le dit pas. C'est ce que
// reçoit qui lance le script depuis un dépôt qui n'a pas encore la règle
// demandée.

const NUMEROS = REGLES.map((r) => r.n);
// Le premier numéro libre : inconnu aujourd'hui, et encore le jour où la liste
// s'allonge.
const INCONNU = Math.max(...NUMEROS) + 1;

const mot = (n: number) => new RegExp(`\\b${n}\\b`);
const premiereLigne = (texte: string) => texte.split("\n")[0] ?? "";

// Un refus : le script s'arrête en erreur, n'écrit rien sur la sortie standard
// (donc rien dans le presse-papiers ni dans un tube), et s'explique sans trace
// d'exécution Python.
function attendreUnRefus(r: ReturnType<typeof provisionner>) {
  expect(r.code).toBeGreaterThan(0);
  expect(r.sortie).toBe("");
  expect(r.erreur).toContain("--seulement");
  expect(r.erreur).not.toContain("Traceback");
}

describe("règles d'alerte : le choix des règles passe avant tout le reste", () => {
  // Les épreuves du groupe suivant lancent le script, donc Python. Celle-ci ne
  // lit que sa source : elle tourne aussi là où python3 manque.
  it("principal() fait vérifier --seulement avant toute sortie, et ne lit pas la liste lui-même", () => {
    const corps =
      /^def principal\(\) -> int:\n([\s\S]*?)^(?=\S)/m.exec(
        SOURCE_PROVISIONNEMENT,
      )?.[1] ?? "";
    const choix = corps.indexOf("choisir_regles(args.seulement)");

    expect(choix, "appel à choisir_regles").toBeGreaterThan(-1);
    for (const suite of [
      "print(",
      "os.environ",
      "script_console(",
      "payload(",
      "trouver_sources(",
      "assurer_dossier(",
      "api(",
    ]) {
      expect(corps.indexOf(suite), suite).toBeGreaterThan(choix);
    }
    expect(corps).not.toMatch(/\bREGLES\b/);
    // Absente, l'option vaut None ; vide, elle vaut "" : les deux ne se
    // confondent que si le défaut est lui-même une chaîne vide.
    expect(corps).toMatch(/add_argument\("--seulement", default=None,/);
  });
});

describe.skipIf(!PYTHON_DISPONIBLE)(
  "règles d'alerte : --seulement ne désigne que des règles connues",
  { timeout: 30_000 },
  () => {
    it.each([["--console"], ["--dry-run"]])(
      "%s : un numéro inconnu n'imprime rien, et le refus dit ce que le script connaît",
      (mode) => {
        const r = provisionner([mode, "--seulement", String(INCONNU)]);

        attendreUnRefus(r);
        expect(premiereLigne(r.erreur)).toMatch(mot(INCONNU));
        for (const n of NUMEROS) expect(r.erreur).toMatch(mot(n));
      },
    );

    it("avec un jeton, le refus tombe avant le premier appel à Grafana", () => {
      // Rien n'écoute sur ce port. Un script qui irait jusqu'à Grafana écrirait
      // « Data sources : » sur la sortie standard, puis tomberait sur la
      // connexion.
      const r = provisionner(["--seulement", String(INCONNU)], {
        GRAFANA_URL: "http://127.0.0.1:9",
        GRAFANA_TOKEN: "jeton-d-essai",
      });

      attendreUnRefus(r);
      expect(premiereLigne(r.erreur)).toMatch(mot(INCONNU));
    });

    it("un seul numéro inconnu suffit : la règle connue demandée avec lui ne part pas", () => {
      const connue = Math.min(...NUMEROS);
      const r = provisionner([
        "--console",
        "--seulement",
        `${connue},${INCONNU}`,
      ]);

      attendreUnRefus(r);
      expect(premiereLigne(r.erreur)).toMatch(mot(INCONNU));
      expect(premiereLigne(r.erreur)).not.toMatch(mot(connue));
    });

    // Une variable de shell restée vide : `--seulement "$N"`.
    it.each([[""], [","], ["  "], [" , ,"]])(
      "une valeur vide (« %s ») ne désigne pas toutes les règles",
      (valeur) => {
        attendreUnRefus(provisionner(["--console", "--seulement", valeur]));
        attendreUnRefus(provisionner(["--dry-run", "--seulement", valeur]));
      },
    );

    it.each([
      ["abc"],
      ["19x"],
      ["1_9"],
      ["+19"],
      ["19.0"],
      ["12-14"],
      ["12;14"],
    ])("« %s » n'est pas un numéro de règle : refusé, et cité", (valeur) => {
      const r = provisionner(["--console", "--seulement", valeur]);

      attendreUnRefus(r);
      expect(premiereLigne(r.erreur)).toContain(`« ${valeur} »`);
    });

    it("un chiffre que Python ne sait pas convertir est refusé sans faire lever le script", () => {
      attendreUnRefus(provisionner(["--console", "--seulement", "²"]));
    });

    it("les écritures admises le restent : espaces, virgule finale, doublon, ordre libre", () => {
      const demandes = [Math.max(...NUMEROS), Math.min(...NUMEROS)];
      const r = scriptDeConsole(
        "--seulement",
        ` ${demandes[0]}, ${demandes[1]},${demandes[0]},`,
      );

      expect(r.code).toBe(0);
      expect(() => new Script(r.texte)).not.toThrow();
      // Dans l'ordre de la liste, chaque règle une fois.
      expect(r.regles.map((c) => c.uid)).toEqual(
        NUMEROS.filter((n) => demandes.includes(n)).map(
          (n) => `humanix-regle-${n}`,
        ),
      );
    });
  },
);
