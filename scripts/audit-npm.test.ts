// SPDX-License-Identifier: AGPL-3.0-or-later
//
// audit-npm.mjs est la garde d'audit npm : le contrôle exigé « npm audit
// (HIGH/CRITICAL) » de toutes les PR, et le job npm-audit de la veille
// planifiée. Impossible de commander une panne du registre dans la suite : on
// exécute donc le script pour de bon, avec node, dans un bac à sable où `npm`
// est une doublure qui rend ce qu'on lui a préparé, sorties réelles de npm 11
// comprises.
//
// Ce que ces tests protègent :
//   - un vert veut dire que npm a rendu un RAPPORT, sur des dépendances, sans
//     avis HIGH ou CRITICAL non accepté. Jusqu'au 30 novembre 2026, le JSON
//     d'erreur que npm écrit quand il n'a pas pu auditer (registre
//     injoignable, verrou absent) était lu comme un rapport vide : le script
//     affichait son ✓ ;
//   - sans rapport, le script sort en code 2 et dit pourquoi, sans conclure
//     ni « rien trouvé » ni « vulnérable » ;
//   - la règle des acceptations datées ne bouge pas : un avis accepté passe,
//     ses paquets touchés par ricochet aussi, une acceptation périmée fait
//     échouer même si l'avis a disparu ;
//   - ce que le script suppose : `npm` dans le chemin, et rien d'autre. Le
//     job planifié n'installe pas node_modules.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(import.meta.dirname, "audit-npm.mjs");
// La doublure est un script `#!/bin/sh`, comme celles des autres suites.
const SH_DISPONIBLE = existsSync("/bin/sh");

const GHSA = "GHSA-aaaa-bbbb-cccc";
const AUTRE_GHSA = "GHSA-dddd-eeee-ffff";
const EN_COURS = "2999-12-31";
const PERIMEE = "2000-01-01";

type Gravite = "info" | "low" | "moderate" | "high" | "critical";
type Avis = {
  nom: string;
  gravite: Gravite;
  /** Un identifiant d'avis, ou le nom du paquet fautif (renvoi). */
  via: string[];
};

/** Un rapport comme npm 11 les écrit (`auditReportVersion: 2`). */
function rapport(avis: Avis[] = [], dependances = 766): string {
  const compte = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const vulnerabilities: Record<string, unknown> = {};
  for (const a of avis) {
    compte[a.gravite] += 1;
    vulnerabilities[a.nom] = {
      name: a.nom,
      severity: a.gravite,
      isDirect: false,
      via: a.via.map((v) =>
        v.startsWith("GHSA-")
          ? {
              source: 1,
              name: a.nom,
              dependency: a.nom,
              title: "avis d'essai",
              url: `https://github.com/advisories/${v}`,
              severity: a.gravite,
              range: "<9.9.9",
            }
          : v,
      ),
      effects: [],
      range: "<9.9.9",
      nodes: [`node_modules/${a.nom}`],
      fixAvailable: false,
    };
  }
  return JSON.stringify(
    {
      auditReportVersion: 2,
      vulnerabilities,
      metadata: {
        vulnerabilities: { ...compte, total: avis.length },
        dependencies: {
          prod: 295,
          dev: 434,
          optional: 137,
          peer: 0,
          peerOptional: 0,
          total: dependances,
        },
      },
    },
    null,
    2,
  );
}

// Ce que npm 11.19 écrit sur sa sortie standard, en code 1, quand il n'a pas
// pu auditer. Relevé le 2026-11-30.
const PANNE_DU_REGISTRE = JSON.stringify(
  {
    message:
      "request to http://127.0.0.1:9/-/npm/v1/security/advisories/bulk failed, reason: connect ECONNREFUSED 127.0.0.1:9",
    error: { summary: "", detail: "" },
  },
  null,
  2,
);
const VERROU_ABSENT = JSON.stringify(
  {
    error: {
      code: "ENOLOCK",
      summary: "This command requires an existing lockfile.",
      detail:
        "Try creating one first with: npm i --package-lock-only\nOriginal error: loadVirtual requires existing shrinkwrap file",
    },
  },
  null,
  2,
);

const acceptation = (id: string, expire: string) =>
  [
    "vulnerabilities:",
    "  # une acceptation d'essai",
    `  - id: ${id}`,
    '    statement: "essai"',
    `    expired_at: ${expire}`,
    "",
  ].join("\n");

// Doublure de npm. Uniquement des commandes internes au shell. Elle journalise
// son appel, écrit $BAC/reponse sur sa sortie standard et sort avec le code de
// $BAC/code. Écrite sans la forme dollar-accolade, que String.raw prendrait
// pour une interpolation.
const DOUBLURE_NPM = String.raw`#!/bin/sh
echo "npm $*" >> "$BAC/journal"
if [ -f "$BAC/reponse" ]; then
  while IFS= read -r ligne || [ -n "$ligne" ]; do
    printf '%s\n' "$ligne"
  done < "$BAC/reponse"
fi
code=0
if [ -f "$BAC/code" ]; then
  read -r code < "$BAC/code"
fi
exit "$code"
`;

type Scenario = {
  /** Ce que npm écrit sur sa sortie standard. Absent : rien. */
  reponse?: string;
  /** Le code de sortie de npm. Absent : 0. */
  code?: number;
  /** Le contenu de .trivyignore.yaml. Absent : pas de fichier. */
  acceptations?: string;
  /** npm n'est pas dans le chemin. */
  sansNpm?: boolean;
};

type Resultat = {
  code: number | null;
  /** Sortie standard et sortie d'erreur du script. */
  sortie: string;
  /** Un appel de la doublure par ligne. */
  journal: string[];
};

const bacs: string[] = [];

function lancer(scenario: Scenario, args: string[] = []): Resultat {
  const bac = mkdtempSync(join(tmpdir(), "audit-npm-"));
  bacs.push(bac);
  writeFileSync(join(bac, "journal"), "");

  // Le script lit `../.trivyignore.yaml` par rapport à son emplacement : on le
  // copie dans le bac, avec le fichier d'acceptations de l'essai. Celui du
  // dépôt n'entre pas en jeu.
  mkdirSync(join(bac, "scripts"));
  copyFileSync(SCRIPT, join(bac, "scripts", "audit-npm.mjs"));
  if (scenario.acceptations !== undefined) {
    writeFileSync(join(bac, ".trivyignore.yaml"), scenario.acceptations);
  }

  const bin = join(bac, "bin");
  mkdirSync(bin);
  if (!scenario.sansNpm) {
    writeFileSync(join(bin, "npm"), DOUBLURE_NPM);
    chmodSync(join(bin, "npm"), 0o755);
  }
  if (scenario.reponse !== undefined) {
    writeFileSync(join(bac, "reponse"), scenario.reponse);
  }
  if (scenario.code !== undefined) {
    writeFileSync(join(bac, "code"), `${scenario.code}\n`);
  }

  const r = spawnSync(
    process.execPath,
    [join(bac, "scripts", "audit-npm.mjs"), ...args],
    {
      encoding: "utf8",
      cwd: bac,
      // Environnement fermé : la doublure, et rien d'autre. Pas le chemin du
      // poste, pas ses variables, pas son npm.
      env: {
        PATH: bin,
        // Le script ne la lit pas ; le type de l'environnement l'exige.
        NODE_ENV: "test",
        BAC: bac,
      },
    },
  );
  return {
    code: r.status,
    sortie: `${r.stdout}${r.stderr}`,
    journal: readFileSync(join(bac, "journal"), "utf8")
      .split("\n")
      .filter(Boolean),
  };
}

afterEach(() => {
  for (const bac of bacs.splice(0)) {
    rmSync(bac, { recursive: true, force: true });
  }
});

describe.skipIf(!SH_DISPONIBLE)(
  "audit-npm.mjs : npm a rendu un rapport",
  { timeout: 30_000 },
  () => {
    it("rapport sain : vert, et le vert dit sur quoi il porte", () => {
      const r = lancer({ reponse: rapport() });

      expect(r.code).toBe(0);
      expect(r.sortie).toContain("✓ Aucune vulnerabilite");
      expect(r.sortie).toContain("766 dependances auditees");
      expect(r.journal).toEqual(["npm audit --json --audit-level=high"]);
    });

    it("des avis moyens seulement : vert, le seuil est HIGH", () => {
      const r = lancer({
        reponse: rapport([{ nom: "moyen", gravite: "moderate", via: [GHSA] }]),
      });

      expect(r.code).toBe(0);
      expect(r.sortie).toContain("✓");
    });

    it.each(["high", "critical"] as const)(
      "un avis %s sans acceptation : rouge, et l'avis est nommé",
      (gravite) => {
        // npm sort en code 1 dès qu'il trouve : le rapport reste un rapport.
        const r = lancer({
          reponse: rapport([{ nom: "fautif", gravite, via: [GHSA] }]),
          code: 1,
        });

        expect(r.code).toBe(1);
        expect(r.sortie).toContain(`fautif (${gravite})  ${GHSA}`);
        expect(r.sortie).not.toContain("✓");
        expect(r.sortie).not.toContain("NON FAIT");
      },
    );

    it("un avis accepté, acceptation en cours : vert, et l'acceptation est dite", () => {
      const r = lancer({
        reponse: rapport([{ nom: "fautif", gravite: "high", via: [GHSA] }]),
        code: 1,
        acceptations: acceptation(GHSA, EN_COURS),
      });

      expect(r.code).toBe(0);
      expect(r.sortie).toContain(
        `○ fautif (high) — acceptation datee : ${GHSA}`,
      );
      expect(r.sortie).toContain("✓");
    });

    it("les paquets touchés par ricochet suivent l'acceptation du fautif", () => {
      const r = lancer({
        reponse: rapport([
          { nom: "fautif", gravite: "high", via: [GHSA] },
          { nom: "relais", gravite: "high", via: ["fautif"] },
          { nom: "sommet", gravite: "high", via: ["relais"] },
        ]),
        code: 1,
        acceptations: acceptation(GHSA, EN_COURS),
      });

      expect(r.code).toBe(0);
      expect(r.sortie).toContain("○ sommet (high)");
    });

    it("deux avis sur un paquet, un seul accepté : rouge", () => {
      const r = lancer({
        reponse: rapport([
          { nom: "fautif", gravite: "high", via: [GHSA, AUTRE_GHSA] },
        ]),
        code: 1,
        acceptations: acceptation(GHSA, EN_COURS),
      });

      expect(r.code).toBe(1);
      expect(r.sortie).toContain(AUTRE_GHSA);
      expect(r.sortie).not.toContain("✓");
    });

    it("une acceptation périmée : rouge, sans même lancer npm", () => {
      const r = lancer({
        reponse: rapport(),
        acceptations: acceptation(GHSA, PERIMEE),
      });

      expect(r.code).toBe(1);
      expect(r.sortie).toContain("PERIMEE");
      expect(r.sortie).toContain(`${GHSA}  expiree le ${PERIMEE}`);
      expect(r.journal).toEqual([]);
    });

    it("transmet à npm la cible et l'exclusion du développement", () => {
      const r = lancer({ reponse: rapport([], 194) }, [
        "--prefix",
        "connectors/mcp-server",
        "--omit-dev",
      ]);

      expect(r.code).toBe(0);
      expect(r.journal).toEqual([
        "npm audit --json --audit-level=high --omit=dev --prefix connectors/mcp-server",
      ]);
      expect(r.sortie).toContain(
        "✓ Aucune vulnerabilite connectors/mcp-server HIGH/CRITICAL non acceptee (194 dependances auditees).",
      );
    });
  },
);

describe.skipIf(!SH_DISPONIBLE)(
  "audit-npm.mjs : pas de rapport, jamais de vert",
  { timeout: 30_000 },
  () => {
    const sain = JSON.parse(rapport()) as Record<string, unknown>;
    const sans = (cle: string) =>
      JSON.stringify(
        Object.fromEntries(Object.entries(sain).filter(([k]) => k !== cle)),
      );
    const avec = (plus: Record<string, unknown>) =>
      JSON.stringify({ ...sain, ...plus });

    it.each<[string, Scenario, string]>([
      [
        "le registre est injoignable",
        { reponse: PANNE_DU_REGISTRE, code: 1 },
        "connect ECONNREFUSED",
      ],
      [
        "le verrou est absent",
        { reponse: VERROU_ABSENT, code: 1 },
        "ENOLOCK -- This command requires an existing lockfile.",
      ],
      ["npm n'écrit rien et sort en erreur", { code: 1 }, "n'a rien ecrit"],
      ["npm n'écrit rien et sort en 0", {}, "n'a rien ecrit"],
      [
        "la sortie n'est pas du JSON",
        { reponse: "<html>503 Service Unavailable</html>", code: 1 },
        "n'est pas du JSON",
      ],
      ["le JSON est un objet vide", { reponse: "{}" }, "ni rapport ni message"],
      ["le JSON vaut null", { reponse: "null" }, "ni rapport ni message"],
      [
        "le rapport n'a pas de `vulnerabilities`",
        { reponse: sans("vulnerabilities") },
        "ni rapport ni message",
      ],
      [
        "`vulnerabilities` est nul",
        { reponse: avec({ vulnerabilities: null }) },
        "ni rapport ni message",
      ],
      [
        "`vulnerabilities` est un tableau",
        { reponse: avec({ vulnerabilities: [] }) },
        "ni rapport ni message",
      ],
      [
        "le rapport n'a pas de `metadata`",
        { reponse: sans("metadata") },
        "ni rapport ni message",
      ],
      [
        "un JSON d'erreur porte aussi un rapport vide",
        { reponse: avec({ error: { code: "E503", summary: "indisponible" } }) },
        "E503 -- indisponible",
      ],
      [
        "le rapport ne porte sur aucune dépendance",
        { reponse: rapport([], 0) },
        "aucune dependance",
      ],
      [
        "npm n'est pas dans le chemin",
        { sansNpm: true },
        "n'a pas pu etre lance (ENOENT)",
      ],
    ])("quand %s : code 2, et la raison est dite", (_cas, scenario, raison) => {
      const r = lancer(scenario);

      expect(r.code).toBe(2);
      expect(r.sortie).toContain("AUDIT NON FAIT");
      expect(r.sortie).toContain(raison);
      expect(r.sortie).not.toContain("✓");
      expect(r.sortie).not.toContain("Aucune vulnerabilite");
    });

    it("nomme la cible quand l'audit du connecteur n'a pas lieu", () => {
      const r = lancer({ reponse: PANNE_DU_REGISTRE, code: 1 }, [
        "--prefix",
        "connectors/mcp-server",
      ]);

      expect(r.code).toBe(2);
      expect(r.sortie).toContain("AUDIT connectors/mcp-server NON FAIT");
    });

    it("une acceptation en cours ne rend pas vert un audit qui n'a pas eu lieu", () => {
      const r = lancer({
        reponse: PANNE_DU_REGISTRE,
        code: 1,
        acceptations: acceptation(GHSA, EN_COURS),
      });

      expect(r.code).toBe(2);
      expect(r.sortie).not.toContain("✓");
    });
  },
);
