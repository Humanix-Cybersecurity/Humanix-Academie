// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La veille planifiée (.github/workflows/security-scheduled.yml) analyse
// chaque jour les images publiées et audite les dépendances npm. Ce workflow
// ne tourne ni sur les PR ni sur les pushs : un retour en arrière ne se verrait
// qu'à la première panne qu'il masquerait. Ces tests lisent donc le fichier, et
// exécutent pour de bon son étape de tirage et son étape d'audit, avec bash,
// dans un bac à sable où `docker` et `node` sont des doublures.
//
// Ce qu'ils protègent : une veille ne finit jamais verte sans avoir analysé.
//   - le tirage échoue dès que Docker échoue, quelle qu'en soit la raison, et
//     ce que Docker a dit reste dans le journal ;
//   - aucune étape d'analyse ne peut être sautée par une condition ;
//   - un run rouge dit vrai sur sa cause : le rappel « image vulnérable » ne
//     sort que si le verdict a tourné et a échoué ;
//   - l'audit npm aussi : son étape rend le code de sortie du script d'audit,
//     et le transmet aux rappels. Le rappel « avis à traiter » ne sort que pour
//     le code 1 ; le code 2 du script (« AUDIT NON FAIT », npm n'a pas rendu
//     de rapport) et tout autre échec ont le leur.
//
// Jusqu'au 30 novembre 2026, tout échec de `docker pull` passait pour un tag
// absent : sortie jetée, analyse sautée, job vert. Ce jour-là, un tirage coupé
// par l'arrêt du runner a écrit « Tag edge inexistant sur GHCR » alors que le
// tag existait.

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
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const RACINE = resolve(import.meta.dirname, "..");
const BASH_DISPONIBLE = spawnSync("bash", ["-c", "exit 0"]).status === 0;

// Tout ce que l'étape a le droit d'appeler en plus de la doublure.
const OUTILS_SUPPOSES = ["bash"];

const IMAGE = "ghcr.io/humanix-cybersecurity/humanix-academie";
// L'expression que le runner remplace avant de lancer une commande.
const TAG_DE_LA_MATRICE = "$" + "{{ matrix.tag }}";

const TIRAGE = `Pull ${TAG_DE_LA_MATRICE}`;
const EXPORT = "Export SARIF";
const ENVOI = "Upload SARIF";
const VERDICT = "Échouer sur HIGH/CRITICAL corrigeables";
const RAPPEL_FAILLE = "Rappel de remédiation si l'image est vulnérable";
const RAPPEL_SANS_ANALYSE = "Signaler une analyse qui n'a pas eu lieu";

const AUDIT_NPM = "Audit HIGH/CRITICAL (production uniquement)";
const RAPPEL_AVIS = "Rapport détaillé si un avis reste à traiter";
const RAPPEL_SANS_AUDIT = "Signaler un audit qui n'a pas eu lieu";

// ---------------------------------------------------------------------------
// Lecture du workflow, sans analyseur YAML (le dépôt n'en déclare pas) : les
// jobs sont les clés à deux espaces sous `jobs:`, les étapes commencent par un
// tiret à six espaces.
// ---------------------------------------------------------------------------
const brut = readFileSync(
  join(RACINE, ".github/workflows/security-scheduled.yml"),
  "utf8",
);
const sansCommentaires = brut
  .split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");

/** Le texte d'un job, commentaires retirés. */
function job(nom: string): string {
  const apresJobs = sansCommentaires.slice(
    sansCommentaires.indexOf("\njobs:\n") + "\njobs:\n".length,
  );
  const lignes = apresJobs.split("\n");
  const debut = lignes.indexOf(`  ${nom}:`);
  if (debut === -1) throw new Error(`job introuvable : ${nom}`);
  const suite = lignes.slice(debut + 1);
  const fin = suite.findIndex((l) => /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
  return (fin === -1 ? suite : suite.slice(0, fin)).join("\n");
}

/** Les étapes d'un job, dans l'ordre : de chaque tiret au tiret suivant. */
function etapesDe(texteDuJob: string): string[] {
  return texteDuJob
    .slice(texteDuJob.indexOf("\n    steps:\n") + "\n    steps:\n".length)
    .split(/\n(?= {6}- )/);
}

const ANALYSE = job("trivy-image");
const ETAPES = etapesDe(ANALYSE);
const ETAPES_DE_L_AUDIT = etapesDe(job("npm-audit"));
const nomDe = (texte: string) =>
  (texte.split("\n")[0] ?? "").replace(/^ {6}- name: /, "");

/** Une étape, par son nom ; sans autre précision, du job d'analyse. */
function etape(nom: string, etapes = ETAPES): string {
  const trouvee = etapes.find((e) => nomDe(e) === nom);
  if (!trouvee) throw new Error(`étape introuvable : ${nom}`);
  return trouvee;
}

/** La commande d'une étape `run`, sur sa ligne ou en bloc. */
function commande(texte: string): string {
  const lignes = texte.split("\n");
  const i = lignes.findIndex((l) => /^ {8}run:/.test(l));
  if (i === -1) throw new Error(`étape sans commande : ${nomDe(texte)}`);
  const surLaLigne = (lignes[i] ?? "").replace(/^ {8}run:\s*/, "");
  if (surLaLigne !== "|") return surLaLigne;
  const corps: string[] = [];
  for (const l of lignes.slice(i + 1)) {
    if (l.trim() !== "" && !l.startsWith(" ".repeat(10))) break;
    corps.push(l.slice(10));
  }
  return corps.join("\n").trimEnd();
}

/** Ce que le runner fait de la commande avant de la lancer, pour un tag. */
function pourLeTag(cmd: string, tag: string): string {
  const rendue = cmd.split(TAG_DE_LA_MATRICE).join(tag);
  if (rendue.includes("$" + "{{")) {
    throw new Error(`expression que ce test ne sait pas évaluer : ${rendue}`);
  }
  return rendue;
}

// ---------------------------------------------------------------------------
// Doublure de docker. Uniquement des commandes internes au shell : elle tourne
// avec le même chemin fermé que l'étape. Elle journalise son appel, puis
// réussit ou tombe en panne selon $PANNE, avec les mots d'un vrai Docker.
// Écrite sans la forme dollar-accolade, que String.raw prendrait pour une
// interpolation.
// ---------------------------------------------------------------------------
const DOUBLURE_DOCKER = String.raw`#!/bin/sh
echo "docker $*" >> "$BAC/journal"
if [ "$1" != "pull" ] || [ "$#" -ne 2 ]; then
  echo "doublure : commande inattendue : $*" >&2
  exit 64
fi
case "$PANNE" in
  "")
    echo "Pulling from humanix-cybersecurity/humanix-academie"
    echo "Digest: sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    echo "Status: Image is up to date for $2"
    echo "$2"
    exit 0
    ;;
  absent)
    echo "Error response from daemon: manifest unknown" >&2
    exit 1
    ;;
  injoignable)
    echo 'Error response from daemon: Get "https://ghcr.io/v2/": dial tcp: lookup ghcr.io: Temporary failure in name resolution' >&2
    exit 1
    ;;
  refuse)
    echo "Error response from daemon: unauthorized" >&2
    exit 1
    ;;
  interrompu)
    echo "Pulling from humanix-cybersecurity/humanix-academie"
    kill -TERM $$
    ;;
esac
echo "doublure : panne inconnue : $PANNE" >&2
exit 70
`;

// Doublure de node, pour l'étape d'audit : elle tient lieu du script d'audit
// lancé par `node`. Elle journalise son appel, écrit une ligne, et sort avec
// le code demandé par $CODE_DU_SCRIPT.
const DOUBLURE_NODE = String.raw`#!/bin/sh
echo "node $*" >> "$BAC/journal"
echo "ce que le script d'audit a ecrit"
exit "$CODE_DU_SCRIPT"
`;

const bacs: string[] = [];

function creerBac(doublures: Record<string, string>): string {
  const bac = mkdtempSync(join(tmpdir(), "veille-planifiee-"));
  bacs.push(bac);
  writeFileSync(join(bac, "journal"), "");

  const bin = join(bac, "bin");
  mkdirSync(bin);
  for (const [nom, texte] of Object.entries(doublures)) {
    writeFileSync(join(bin, nom), texte);
    chmodSync(join(bin, nom), 0o755);
  }

  const outils = join(bac, "outils");
  mkdirSync(outils);
  const dossiers = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const outil of OUTILS_SUPPOSES) {
    const trouve = dossiers
      .map((dossier) => join(dossier, outil))
      .find((chemin) => existsSync(chemin));
    if (!trouve) {
      throw new Error(`outil supposé introuvable sur ce poste : ${outil}`);
    }
    symlinkSync(trouve, join(outils, outil));
  }
  return bac;
}

type Resultat = {
  code: number | null;
  /** Sortie standard et sortie d'erreur de l'étape. */
  sortie: string;
  /** Un appel de la doublure par ligne, dans l'ordre. */
  journal: string[];
  /** L'étape a-t-elle publié une sortie (`$GITHUB_OUTPUT`) ? */
  aPublieUneSortie: boolean;
};

/** Exécute l'étape de tirage du workflow, telle qu'elle y est écrite. */
function tirer(tag: string, panne = ""): Resultat {
  const bac = creerBac({ docker: DOUBLURE_DOCKER });
  const script = join(bac, "etape.sh");
  writeFileSync(script, `${pourLeTag(commande(etape(TIRAGE)), tag)}\n`);
  // Comme le runner : `bash -e {0}`, lu dans le journal d'un exécuteur.
  const r = spawnSync("bash", ["-e", script], {
    encoding: "utf8",
    // Environnement fermé : la doublure, bash, et rien d'autre. Pas le chemin
    // du poste, pas ses variables.
    env: {
      PATH: `${join(bac, "bin")}:${join(bac, "outils")}`,
      // L'étape ne la lit pas ; le type de l'environnement l'exige.
      NODE_ENV: "test",
      BAC: bac,
      PANNE: panne,
      GHCR_IMAGE: IMAGE,
      GITHUB_OUTPUT: join(bac, "sorties"),
    },
  });
  return {
    code: r.status,
    sortie: `${r.stdout}${r.stderr}`,
    journal: readFileSync(join(bac, "journal"), "utf8")
      .split("\n")
      .filter(Boolean),
    aPublieUneSortie: existsSync(join(bac, "sorties")),
  };
}

type Audit = {
  code: number | null;
  /** Sortie standard et sortie d'erreur de l'étape. */
  sortie: string;
  /** Un appel de la doublure par ligne. */
  journal: string[];
  /** Ce que l'étape a publié pour les suivantes (`$GITHUB_OUTPUT`). */
  sorties: string;
};

/** Exécute l'étape d'audit du workflow, le script sortant avec ce code. */
function auditer(codeDuScript: number): Audit {
  const bac = creerBac({ node: DOUBLURE_NODE });
  const texte = commande(etape(AUDIT_NPM, ETAPES_DE_L_AUDIT));
  if (texte.includes("$" + "{{")) {
    throw new Error(`expression que ce test ne sait pas évaluer : ${texte}`);
  }
  const script = join(bac, "etape.sh");
  writeFileSync(script, `${texte}\n`);
  const sorties = join(bac, "sorties");
  const r = spawnSync("bash", ["-e", script], {
    encoding: "utf8",
    env: {
      PATH: `${join(bac, "bin")}:${join(bac, "outils")}`,
      NODE_ENV: "test",
      BAC: bac,
      CODE_DU_SCRIPT: String(codeDuScript),
      GITHUB_OUTPUT: sorties,
    },
  });
  return {
    code: r.status,
    sortie: `${r.stdout}${r.stderr}`,
    journal: readFileSync(join(bac, "journal"), "utf8")
      .split("\n")
      .filter(Boolean),
    sorties: existsSync(sorties) ? readFileSync(sorties, "utf8") : "",
  };
}

afterEach(() => {
  for (const bac of bacs.splice(0)) {
    rmSync(bac, { recursive: true, force: true });
  }
});

describe.skipIf(!BASH_DISPONIBLE)(
  "veille planifiée : le tirage, exécuté pour de bon",
  { timeout: 30_000 },
  () => {
    it.each(["edge", "latest"])(
      "tire %s, et le journal dit quelle image",
      (tag) => {
        const r = tirer(tag);

        expect(r.code).toBe(0);
        expect(r.journal).toEqual([`docker pull ${IMAGE}:${tag}`]);
        // La sortie de Docker n'est pas jetée : on y lit l'empreinte analysée.
        expect(r.sortie).toContain("Digest: sha256:");
      },
    );

    it.each([
      ["le tag est absent du registre", "absent", "manifest unknown"],
      ["le registre est injoignable", "injoignable", "dial tcp"],
      ["le registre refuse l'accès", "refuse", "unauthorized"],
    ])("échoue quand %s, et Docker dit pourquoi", (_cas, panne, message) => {
      const r = tirer("edge", panne);

      expect(r.code).toBe(1);
      expect(r.sortie).toContain(message);
      expect(r.journal).toEqual([`docker pull ${IMAGE}:edge`]);
    });

    it("échoue quand le tirage est interrompu, comme le 30 novembre 2026", () => {
      const r = tirer("edge", "interrompu");

      // 143 : la commande est morte d'un SIGTERM. L'étape ne s'en remet pas.
      expect(r.code).toBe(143);
      expect(r.sortie).not.toMatch(/inexistant|ignor/i);
    });

    it.each([
      ["sans panne", ""],
      ["tag absent", "absent"],
      ["registre injoignable", "injoignable"],
      ["accès refusé", "refuse"],
      ["tirage interrompu", "interrompu"],
    ])("ne publie aucune sortie d'étape (%s)", (_cas, panne) => {
      // L'ancienne étape écrivait `found=true` ou `found=false`, et les
      // suivantes se sautaient d'après cette sortie. Plus rien à lire : elles
      // tournent toujours.
      expect(tirer("edge", panne).aPublieUneSortie).toBe(false);
    });
  },
);

describe("security-scheduled.yml : pas de vert sans analyse", () => {
  it("connaît les étapes du job d'analyse, dans l'ordre", () => {
    expect(ETAPES.map(nomDe)).toEqual([
      "Checkout (pour .trivyignore.yaml)",
      "Login to GHCR",
      TIRAGE,
      EXPORT,
      ENVOI,
      VERDICT,
      RAPPEL_FAILLE,
      RAPPEL_SANS_ANALYSE,
      "Cleanup",
    ]);
  });

  it.each([TIRAGE, EXPORT, ENVOI, VERDICT])(
    "« %s » tourne sans condition ni tolérance",
    (nom) => {
      const texte = etape(nom);

      expect(texte).not.toMatch(/^ {8}if:/m);
      expect(texte).not.toMatch(/^ {8}continue-on-error:/m);
    },
  );

  it("aucune étape ne dépend d'une sortie du tirage", () => {
    expect(ANALYSE).not.toContain("steps.pull");
    expect(ANALYSE).not.toContain("GITHUB_OUTPUT");
  });

  it("l'export et le verdict portent sur l'image qui vient d'être tirée", () => {
    const reference = `"\${GHCR_IMAGE}:${TAG_DE_LA_MATRICE}"`;

    expect(commande(etape(TIRAGE))).toContain(reference);
    expect(commande(etape(EXPORT))).toContain(reference);
    expect(commande(etape(VERDICT))).toContain(reference);
  });

  it("le verdict peut échouer : Trivy sort en erreur sur une faille", () => {
    expect(commande(etape(VERDICT))).toContain("--exit-code 1");
  });

  it("un run rouge dit vrai sur sa cause", () => {
    expect(etape(VERDICT)).toMatch(/^ {8}id: verdict$/m);
    // Le rappel « image vulnérable » : seulement si le verdict a échoué.
    expect(etape(RAPPEL_FAILLE)).toMatch(
      /^ {8}if: failure\(\) && steps\.verdict\.conclusion == 'failure'$/m,
    );
    // Tout autre échec : l'analyse n'a pas eu lieu, et le résumé le dit.
    expect(etape(RAPPEL_SANS_ANALYSE)).toMatch(
      /^ {8}if: failure\(\) && steps\.verdict\.conclusion != 'failure'$/m,
    );
    expect(commande(etape(RAPPEL_SANS_ANALYSE))).toContain("NON ANALYSÉE");
  });

  it("aucun `continue-on-error` dans le workflow", () => {
    expect(sansCommentaires).not.toContain("continue-on-error");
  });
});

describe.skipIf(!BASH_DISPONIBLE)(
  "veille planifiée : l'audit npm, exécuté pour de bon",
  { timeout: 30_000 },
  () => {
    it.each([
      ["rien à signaler", 0],
      ["avis non accepté ou acceptation périmée", 1],
      ["audit non fait", 2],
      ["node introuvable", 127],
    ])(
      "%s : l'étape rend le code %i du script et le transmet",
      (_cas, code) => {
        const r = auditer(code);

        // L'étape échoue toujours quand le script échoue : transmettre le code
        // aux rappels ne doit jamais l'avaler.
        expect(r.code).toBe(code);
        expect(r.sorties).toBe(`code=${code}\n`);
        expect(r.journal).toEqual(["node scripts/audit-npm.mjs --omit-dev"]);
        expect(r.sortie).toContain("ce que le script d'audit a ecrit");
      },
    );
  },
);

describe("security-scheduled.yml : un audit rouge dit vrai sur sa cause", () => {
  it("connaît les étapes du job d'audit, dans l'ordre", () => {
    expect(ETAPES_DE_L_AUDIT.map(nomDe)).toEqual([
      "Checkout",
      "Setup Node.js",
      AUDIT_NPM,
      RAPPEL_AVIS,
      RAPPEL_SANS_AUDIT,
    ]);
  });

  it("l'audit tourne sans condition ni tolérance, sous l'identifiant lu par les rappels", () => {
    const texte = etape(AUDIT_NPM, ETAPES_DE_L_AUDIT);

    expect(texte).toMatch(/^ {8}id: audit$/m);
    expect(texte).not.toMatch(/^ {8}if:/m);
    expect(texte).not.toMatch(/^ {8}continue-on-error:/m);
  });

  it("le rappel « avis à traiter » ne sort que pour le code 1 du script", () => {
    const rappel = etape(RAPPEL_AVIS, ETAPES_DE_L_AUDIT);

    expect(rappel).toMatch(
      /^ {8}if: failure\(\) && steps\.audit\.outputs\.code == '1'$/m,
    );
    // Le code 1 couvre deux causes : le résumé ne promet pas une CVE.
    expect(commande(rappel)).toContain("acceptation de risque est périmée");
  });

  it("tout autre échec dit que l'audit n'a pas eu lieu", () => {
    // Code 2 du script, code inattendu, ou étape d'audit jamais atteinte :
    // dans ce dernier cas la sortie est vide, donc différente de '1'.
    const rappel = etape(RAPPEL_SANS_AUDIT, ETAPES_DE_L_AUDIT);

    expect(rappel).toMatch(
      /^ {8}if: failure\(\) && steps\.audit\.outputs\.code != '1'$/m,
    );
    expect(commande(rappel)).toContain("AUDIT NON FAIT");
  });
});
