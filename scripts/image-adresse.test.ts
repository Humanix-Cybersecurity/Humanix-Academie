// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'image ne fige pas une adresse vide.
//
// Next écrit dans le code, à la construction, la valeur de toute variable
// NEXT_PUBLIC_* déclarée à ce moment-là, même vide, côté serveur compris.
// L'image publiée est construite sans adresse. Constaté le 2026-12-24, en la
// construisant comme le workflow de publication : le code compilé ne contenait
// plus aucune lecture de NEXT_PUBLIC_APP_URL ni de NEXT_PUBLIC_BASE_URL.
// L'instance ne lisait donc jamais son adresse, quoi que dise l'environnement
// du conteneur : le lien de désinscription des courriels y était relatif, et
// le cookie de session n'avait pas de domaine.
//
// Le Dockerfile retire donc ces deux variables de l'environnement quand elles
// sont vides, dans l'étape même qui lance `npm run build`. Une variable
// absente à la construction reste une lecture de `process.env`, faite par le
// serveur quand il tourne.
//
// Ces tests exécutent cette étape pour de bon, avec sh, comme le fait la
// construction de l'image. `npm` y est une doublure, seule commande du chemin,
// qui écrit ce qu'elle reçoit : ses arguments et son environnement.
//
// Ce qu'ils protègent :
//   - une adresse vide n'est pas déclarée à la construction ;
//   - une adresse réglée, celle que passe docker-compose, y arrive intacte ;
//   - la valeur n'est jamais relue comme du shell ;
//   - une construction qui échoue fait échouer l'étape.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const RACINE = resolve(import.meta.dirname, "..");
const dockerfile = readFileSync(join(RACINE, "Dockerfile"), "utf8");
const SH_DISPONIBLE = spawnSync("/bin/sh", ["-c", "exit 0"]).status === 0;

const ADRESSES = ["NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_BASE_URL"] as const;

type Instruction = { stage: string; texte: string };

/**
 * Les instructions du Dockerfile, lues comme Docker les lit : une ligne de
 * commentaire disparaît, même au milieu d'une instruction, et une ligne qui
 * finit par une barre oblique inversée se poursuit sur la suivante.
 */
function instructions(texte: string): Instruction[] {
  const lues: Instruction[] = [];
  let stage = "";
  let courante: string | null = null;
  for (const ligne of texte.split("\n")) {
    if (ligne.trimStart().startsWith("#")) continue;
    if (courante === null && ligne.trim() === "") continue;
    const sePoursuit = ligne.endsWith("\\");
    courante = (courante ?? "") + (sePoursuit ? ligne.slice(0, -1) : ligne);
    if (sePoursuit) continue;
    stage = /^FROM \S+ AS (\w+)/.exec(courante)?.[1] ?? stage;
    lues.push({ stage, texte: courante });
    courante = null;
  }
  return lues;
}

const constructions = instructions(dockerfile).filter(
  (i) => /^RUN\s/.test(i.texte) && /\bnpm run build\b/.test(i.texte),
);
/** Ce que Docker passe à `/bin/sh -c` pour l'étape de construction. */
const commande = (constructions[0]?.texte ?? "").replace(/^RUN\s+/, "");

describe("l'étape qui construit l'application", () => {
  it("est unique, et dans le stage builder", () => {
    expect(constructions.map((i) => i.stage)).toEqual(["builder"]);
  });

  // Dans la même étape : un `unset` fait dans une étape à part ne vaut plus
  // rien à la suivante.
  it.each(ADRESSES)("retire %s avant de lancer npm", (nom) => {
    const avantNpm = commande.slice(0, commande.indexOf("npm run build"));
    expect(avantNpm).toMatch(new RegExp(`\\bunset\\b[^;&|]*\\b${nom}\\b`));
  });
});

// ---------------------------------------------------------------------------
// L'étape, exécutée.
// ---------------------------------------------------------------------------

type Recu = {
  args: string[];
  /** `null` : la variable n'est pas dans l'environnement. */
  env: Record<string, string | null>;
};

/** Ce que la doublure relève de son environnement. */
const RELEVEES = [...ADRESSES, "NEXT_PUBLIC_APP_NAME", "AUTH_SECRET"] as const;

// La doublure de npm, écrite en sh et sans autre commande que celles du
// shell : le chemin de l'étape ne contient qu'elle. Elle écrit ses arguments
// dans $BAC/args, un par ligne, et chaque variable de son environnement dans
// $BAC/env/<nom>. Une variable absente ne laisse pas de fichier : c'est ce qui
// la distingue d'une variable vide. Elle sort avec le code de $CODE_DE_NPM.
const DOUBLURE = [
  "#!/bin/sh",
  `printf '%s\\n' "$@" > "$BAC/args"`,
  ...RELEVEES.map(
    (nom) =>
      `[ -z "\${${nom}+x}" ] || printf '%s' "$${nom}" > "$BAC/env/${nom}"`,
  ),
  'exit "$CODE_DE_NPM"',
  "",
].join("\n");

const bacs: string[] = [];

afterEach(() => {
  for (const bac of bacs.splice(0)) {
    rmSync(bac, { recursive: true, force: true });
  }
});

/** Ce que la doublure a laissé dans le bac, ou `null` sans appel de npm. */
function relire(bac: string): Recu | null {
  if (!existsSync(join(bac, "args"))) return null;
  const lu = (nom: string) => readFileSync(join(bac, nom), "utf8");
  return {
    args: lu("args").split("\n").slice(0, -1),
    env: Object.fromEntries(
      RELEVEES.map((nom) => [
        nom,
        existsSync(join(bac, "env", nom)) ? lu(join("env", nom)) : null,
      ]),
    ),
  };
}

/**
 * Exécute l'étape avec cet environnement. `npm` est une doublure : elle écrit
 * dans le bac ce qu'elle reçoit, puis sort avec le code demandé.
 */
function executer(
  environnement: Record<string, string>,
  codeDeNpm = 0,
): { code: number | null; recu: Recu | null; bac: string } {
  const bac = mkdtempSync(join(tmpdir(), "image-adresse-"));
  bacs.push(bac);
  mkdirSync(join(bac, "bin"));
  mkdirSync(join(bac, "env"));
  const doublure = join(bac, "bin", "npm");
  writeFileSync(doublure, DOUBLURE);
  chmodSync(doublure, 0o755);

  const r = spawnSync("/bin/sh", ["-c", commande], {
    cwd: bac,
    encoding: "utf8",
    // Environnement fermé : la doublure, et rien d'autre. Pas le chemin du
    // poste, pas ses variables, pas son npm.
    env: {
      PATH: join(bac, "bin"),
      // L'étape ne la lit pas ; le type de l'environnement l'exige.
      NODE_ENV: "test",
      BAC: bac,
      CODE_DE_NPM: String(codeDeNpm),
      ...environnement,
    },
  });
  return { code: r.status, recu: relire(bac), bac };
}

describe.skipIf(!SH_DISPONIBLE)("l'étape de construction, exécutée", () => {
  it("lance npm run build, avec le secret de construction", () => {
    const { code, recu } = executer({});

    expect(code).toBe(0);
    expect(recu?.args).toEqual(["run", "build"]);
    expect(recu?.env.AUTH_SECRET).toBe("build-time-only-not-a-real-secret");
  });

  it("ne déclare pas une adresse vide : c'est le cas de l'image publiée", () => {
    const { code, recu } = executer({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_BASE_URL: "",
    });

    expect(code).toBe(0);
    expect(recu?.env.NEXT_PUBLIC_APP_URL).toBeNull();
    expect(recu?.env.NEXT_PUBLIC_BASE_URL).toBeNull();
  });

  it("ne se trompe pas quand les variables ne sont pas déclarées du tout", () => {
    const { code, recu } = executer({});

    expect(code).toBe(0);
    expect(recu?.env.NEXT_PUBLIC_APP_URL).toBeNull();
    expect(recu?.env.NEXT_PUBLIC_BASE_URL).toBeNull();
  });

  it("garde une adresse réglée et retire l'autre, vide : c'est le compose par défaut", () => {
    const { recu } = executer({
      NEXT_PUBLIC_APP_URL: "http://localhost",
      NEXT_PUBLIC_BASE_URL: "",
    });

    expect(recu?.env.NEXT_PUBLIC_APP_URL).toBe("http://localhost");
    expect(recu?.env.NEXT_PUBLIC_BASE_URL).toBeNull();
  });

  it("garde les deux adresses quand elles sont réglées", () => {
    const { recu } = executer({
      NEXT_PUBLIC_APP_URL: "https://academie.entreprise.example",
      NEXT_PUBLIC_BASE_URL: "https://academie.entreprise.example",
    });

    expect(recu?.env.NEXT_PUBLIC_APP_URL).toBe(
      "https://academie.entreprise.example",
    );
    expect(recu?.env.NEXT_PUBLIC_BASE_URL).toBe(
      "https://academie.entreprise.example",
    );
  });

  // Étendre le retrait à une autre variable demande de vérifier d'abord
  // qu'aucun composant client ne la lit : le navigateur ne connaît que la
  // valeur de la construction. Deux de celles du Dockerfile sont lues par
  // components/PlausibleLoader.tsx.
  it("ne touche qu'aux deux adresses : une autre variable vide reste déclarée", () => {
    const { recu } = executer({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_BASE_URL: "",
      NEXT_PUBLIC_APP_NAME: "",
    });

    expect(recu?.env.NEXT_PUBLIC_APP_NAME).toBe("");
  });

  it.each([
    ['x"; : > "$BAC/injecte"; echo "'],
    ["$(: > $BAC/injecte)"],
    ["`: > $BAC/injecte`"],
    ["a b ; : > $BAC/injecte"],
  ])("passe la valeur telle quelle, sans la relire : %s", (valeur) => {
    const { code, recu, bac } = executer({
      NEXT_PUBLIC_APP_URL: valeur,
      NEXT_PUBLIC_BASE_URL: valeur,
    });

    expect(code).toBe(0);
    expect(recu?.env.NEXT_PUBLIC_APP_URL).toBe(valeur);
    expect(recu?.env.NEXT_PUBLIC_BASE_URL).toBe(valeur);
    // Rien d'autre dans le bac que ce que le test et la doublure y posent.
    expect(readdirSync(bac).sort()).toEqual(["args", "bin", "env"]);
  });

  it("échoue quand la construction échoue", () => {
    expect(executer({ NEXT_PUBLIC_APP_URL: "" }, 3).code).toBe(3);
    expect(executer({ NEXT_PUBLIC_APP_URL: "http://localhost" }, 3).code).toBe(
      3,
    );
  });
});
