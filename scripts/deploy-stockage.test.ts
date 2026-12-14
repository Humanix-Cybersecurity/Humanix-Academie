// SPDX-License-Identifier: AGPL-3.0-or-later
//
// deploy-stockage.sh porte deux gestes de deploy.sh : refuser une construction
// qui n'a pas la place d'aboutir, et retirer les images d'avant une fois la
// livraison faite. Le 2026-12-14, le premier a annoncé 26 Go libres juste
// avant un « no space left on device » : il mesurait le dossier de la pile,
// pas celui où le moteur range ses images, et ne comptait pas les inodes. Le
// second n'existait pas : 9127 images s'étaient accumulées.
//
// Le fichier se source. On l'exécute ici pour de bon, avec bash, dans un bac à
// sable où df et le moteur sont des doublures qui répondent d'après de petits
// fichiers. Le chemin ne contient que les doublures et OUTILS_SUPPOSES : pas
// d'awk, que les exécuteurs de la CI n'ont pas.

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

const SCRIPT = resolve(import.meta.dirname, "deploy-stockage.sh");
const DEPLOY = resolve(import.meta.dirname, "deploy.sh");
const BASH_DISPONIBLE = spawnSync("bash", ["-c", "exit 0"]).status === 0;

// basename ne sert qu'aux doublures.
const OUTILS_SUPPOSES = [
  "bash",
  "basename",
  "cat",
  "cut",
  "grep",
  "tail",
  "tr",
];

const GO = 1024 * 1024;

// Les doublures sont écrites sans la forme dollar-accolade, que String.raw
// prendrait pour une interpolation.
const DOUBLURE_DF = String.raw`#!/bin/sh
# Doublure de df : « df -P -k <dossier> » ou « df -P -i <dossier> ». Répond
# d'après $BAC/df/<pile|images>.<k|i>, quatre nombres : total, pris, libre.
echo "df $*" >> "$BAC/journal"
if [ "$3" = "." ]; then lieu=pile; else lieu=images; fi
f="$BAC/df/$lieu.$(echo "$2" | tr -d -)"
[ -f "$f" ] || exit 1
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/sda1    $(cat "$f") 50% /"
`;

const DOUBLURE_MOTEUR = String.raw`#!/bin/sh
# Doublure de podman et de docker : journalise, répond d'après $BAC/moteur.
echo "$(basename "$0") $*" >> "$BAC/journal"
m="$BAC/moteur"
case "$1" in
  info)
    [ -f "$m/racine" ] || exit 125
    cat "$m/racine"
    ;;
  image)
    case "$*" in
      *--external*) [ -f "$m/sans-external" ] && { echo "Error: unknown flag: --external"; exit 125; } ;;
    esac
    if [ -f "$m/menage-echoue" ]; then
      echo "deadbeef"
      echo "Error: image used by 12acb4d283a1: image is in use by a container"
      exit 125
    fi
    cat "$m/retirees"
    ;;
esac
exit 0
`;

type Scenario = {
  moteur?: "podman" | "docker";
  /** Place libre en Ko, dossier de la pile puis dossier des images. */
  libreKo?: [number, number];
  /** Inodes (total, libres), dossier de la pile puis dossier des images. */
  inodes?: [[number, number], [number, number]];
  /** Le moteur ne dit pas où il range ses images. */
  racineInconnue?: boolean;
  /** Fichiers d'état du moteur en plus : nom vers contenu. */
  moteurEtat?: Record<string, string>;
};

const bacs: string[] = [];

afterEach(() => {
  for (const bac of bacs.splice(0))
    rmSync(bac, { recursive: true, force: true });
});

function executable(chemin: string, contenu: string) {
  writeFileSync(chemin, contenu);
  chmodSync(chemin, 0o755);
}

function lancer(fonction: string, scenario: Scenario = {}) {
  const moteur = scenario.moteur ?? "podman";
  const bac = mkdtempSync(join(tmpdir(), "hx-stockage-"));
  bacs.push(bac);
  const bin = join(bac, "bin");
  const images = join(bac, "images");
  for (const d of [bin, images, join(bac, "df"), join(bac, "moteur")])
    mkdirSync(d);

  for (const outil of OUTILS_SUPPOSES) {
    const trouve = spawnSync("sh", ["-c", `command -v ${outil}`])
      .stdout.toString()
      .trim();
    if (!trouve)
      throw new Error(`outil supposé introuvable sur ce poste : ${outil}`);
    symlinkSync(trouve, join(bin, outil));
  }
  executable(join(bin, "df"), DOUBLURE_DF);
  executable(join(bin, moteur), DOUBLURE_MOTEUR);

  const [pileKo, imagesKo] = scenario.libreKo ?? [26 * GO, 26 * GO];
  const [pileI, imagesI] = scenario.inodes ?? [
    [3_276_800, 2_000_000],
    [3_276_800, 2_000_000],
  ];
  writeFileSync(join(bac, "df", "pile.k"), `${49 * GO} 0 ${pileKo}`);
  writeFileSync(join(bac, "df", "images.k"), `${196 * GO} 0 ${imagesKo}`);
  writeFileSync(join(bac, "df", "pile.i"), `${pileI[0]} 0 ${pileI[1]}`);
  writeFileSync(join(bac, "df", "images.i"), `${imagesI[0]} 0 ${imagesI[1]}`);
  if (!scenario.racineInconnue)
    writeFileSync(join(bac, "moteur", "racine"), `${images}\n`);
  writeFileSync(join(bac, "moteur", "retirees"), "aaa111\nbbb222\nccc333\n");
  for (const [nom, contenu] of Object.entries(scenario.moteurEtat ?? {})) {
    writeFileSync(join(bac, "moteur", nom), contenu);
  }

  // L'appelant minimal : ce que deploy.sh fournit au fichier sourcé.
  const appelant = [
    "set -euo pipefail",
    `log()  { printf '[deploy] %s\\n' "$*"; }`,
    `warn() { printf '[deploy] ATTENTION : %s\\n' "$*" >&2; }`,
    `die()  { printf '[deploy] ERREUR : %s\\n' "$*" >&2; exit "\${2:-1}"; }`,
    `MOTEUR_BIN="${moteur}"`,
    `. "${SCRIPT}"`,
    fonction,
    "echo FIN",
  ].join("\n");

  // Par un fichier et non par « bash -c » : lancé par -c avec une entrée qui
  // n'est pas un terminal, bash peut se croire appelé à distance et lire le
  // .bashrc du poste, qui remet le PATH d'origine et contourne les doublures.
  const fichier = join(bac, "appelant.sh");
  writeFileSync(fichier, `${appelant}\n`);
  const r = spawnSync("bash", [fichier], {
    cwd: bac,
    env: { ...process.env, PATH: bin, BAC: bac },
    encoding: "utf8",
  });
  const journal = existsSync(join(bac, "journal"))
    ? readFileSync(join(bac, "journal"), "utf8").trim().split("\n")
    : [];
  return {
    code: r.status,
    sortie: r.stdout,
    erreurs: r.stderr,
    journal,
    images,
  };
}

describe.skipIf(!BASH_DISPONIBLE)(
  "deploy-stockage.sh : place avant de construire",
  () => {
    it("laisse construire quand les deux dossiers ont de la place", () => {
      const r = lancer("stockage_verifier");
      expect(r.code).toBe(0);
      expect(r.sortie).toContain("Espace disponible sur . : 26 Go");
      expect(r.sortie).toContain(`Espace disponible sur ${r.images} : 26 Go`);
      expect(r.sortie).toContain("FIN");
    });

    it("refuse quand le dossier des images est plein alors que celui de la pile ne l'est pas", () => {
      // Ce que l'ancien contrôle ne voyait pas : de la place côté pile, plus
      // rien côté images.
      const r = lancer("stockage_verifier", { libreKo: [26 * GO, 300 * 1024] });
      expect(r.code).toBe(7);
      expect(r.erreurs).toContain(
        `espace disque insuffisant sur ${r.images} : 300 Mo libres`,
      );
      expect(r.erreurs).toContain("podman image prune -f");
      expect(r.sortie).not.toContain("FIN");
    });

    it("refuse quand le dossier de la pile est plein", () => {
      const r = lancer("stockage_verifier", { libreKo: [4 * GO, 26 * GO] });
      expect(r.code).toBe(7);
      expect(r.erreurs).toContain(
        "espace disque insuffisant sur . : 4096 Mo libres",
      );
    });

    it("refuse quand les inodes manquent alors que les octets sont là", () => {
      const r = lancer("stockage_verifier", {
        inodes: [
          [3_276_800, 2_000_000],
          [3_276_800, 1_200],
        ],
      });
      expect(r.code).toBe(7);
      expect(r.erreurs).toContain(
        `inodes insuffisants sur ${r.images} : 1200 libres`,
      );
    });

    it("ne refuse pas un système de fichiers sans table d'inodes", () => {
      const r = lancer("stockage_verifier", {
        inodes: [
          [0, 0],
          [0, 0],
        ],
      });
      expect(r.code).toBe(0);
    });

    it("mesure le seul dossier de la pile, en le disant, si le moteur ne dit pas où sont ses images", () => {
      const r = lancer("stockage_verifier", { racineInconnue: true });
      expect(r.code).toBe(0);
      expect(r.erreurs).toContain("dossier des images du moteur inconnu");
      expect(r.journal.filter((l) => l.startsWith("df "))).toEqual([
        "df -P -k .",
        "df -P -i .",
        "df -P -i .",
      ]);
    });

    it("demande son dossier à docker par DockerRootDir", () => {
      const r = lancer("stockage_verifier", { moteur: "docker" });
      expect(r.code).toBe(0);
      expect(r.journal[0]).toBe("docker info --format {{.DockerRootDir}}");
    });
  },
);

describe.skipIf(!BASH_DISPONIBLE)(
  "deploy-stockage.sh : ménage après la livraison",
  () => {
    it("retire les images sans étiquette, conteneurs de construction orphelins compris", () => {
      const r = lancer("images_elaguer");
      expect(r.code).toBe(0);
      expect(r.journal).toEqual(["podman image prune -f --external"]);
      expect(r.sortie).toContain("3 image(s) retiree(s)");
    });

    it("ne retire jamais par --all : une image étiquetée ou tenue par un conteneur reste", () => {
      const r = lancer("images_elaguer");
      expect(r.journal.join("\n")).not.toMatch(/--all|\s-a\b|system prune|rmi/);
    });

    it("retombe sur la forme simple si podman ne connaît pas --external", () => {
      const r = lancer("images_elaguer", {
        moteurEtat: { "sans-external": "" },
      });
      expect(r.code).toBe(0);
      expect(r.journal).toEqual([
        "podman image prune -f --external",
        "podman image prune -f",
      ]);
      expect(r.sortie).toContain("3 image(s) retiree(s)");
    });

    it("n'échoue pas la livraison quand le ménage échoue", () => {
      const r = lancer("images_elaguer", {
        moteurEtat: { "menage-echoue": "" },
      });
      expect(r.code).toBe(0);
      expect(r.erreurs).toContain("menage des images incomplet");
      expect(r.erreurs).toContain("image is in use by a container");
      expect(r.erreurs).toContain("La livraison, elle, est faite");
      expect(r.sortie).toContain("FIN");
    });

    it("n'emploie pas --external avec docker, qui ne l'a pas", () => {
      const r = lancer("images_elaguer", {
        moteur: "docker",
        moteurEtat: {
          retirees:
            "Deleted Images:\ndeleted: sha256:aaa\n\nTotal reclaimed space: 2.1GB\n",
        },
      });
      expect(r.code).toBe(0);
      expect(r.journal).toEqual(["docker image prune -f"]);
      expect(r.sortie).toContain("Total reclaimed space: 2.1GB");
    });
  },
);

describe("deploy.sh : branchement", () => {
  const deploy = readFileSync(DEPLOY, "utf8");

  it("contrôle la place avant de construire", () => {
    expect(deploy.indexOf("\nstockage_verifier\n")).toBeGreaterThan(0);
    expect(deploy.indexOf("\nstockage_verifier\n")).toBeLessThan(
      deploy.indexOf("$COMPOSE build app"),
    );
  });

  it("ne fait le ménage qu'après avoir vu le service répondre", () => {
    expect(deploy.indexOf("\nimages_elaguer\n")).toBeGreaterThan(
      deploy.indexOf('log "OK : service healthy."'),
    );
  });

  it("source le fichier après avoir fixé le moteur", () => {
    const source = deploy.indexOf('. "$SCRIPT_DIR/deploy-stockage.sh"');
    expect(source).toBeGreaterThan(deploy.indexOf('MOTEUR_BIN="podman"'));
    expect(source).toBeLessThan(deploy.indexOf("\nstockage_verifier\n"));
  });
});
