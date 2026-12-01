// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les connecteurs Splunk et Microsoft Sentinel (connectors/, Python) et leurs
// pages ne disent et ne cherchent que ce que l'export contient.
//
// Constats verifies a la source le 2026-12-01 (documentation des editeurs) et
// dans notre code :
//   - les recherches Splunk fournies classaient le score avec des seuils de
//     40, 60 et 80 alors qu'il est exporte entre 0 et 1 ; l'une lisait un
//     champ `service` que l'export n'a pas ; une autre ne pouvait rien rendre ;
//   - « Splunk CIM v1 » n'est pas une version du Common Information Model :
//     c'est le nom de NOTRE format ; sept champs portent un nom du CIM ;
//   - le portail Azure attend un fichier d'exemple, pas une liste de colonnes ;
//     l'identifiant immuable se lit dans « JSON View » ; le menu s'appelle
//     « Microsoft Entra ID ».
// Aucun des deux connecteurs n'a ete essaye contre un systeme reel.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FrameworkMapping } from "@/lib/mapping-grc";
import { buildSplunkCimNdjson, type SiemEvidence } from "./siem-formatters";

const lire = (chemin: string) =>
  readFileSync(join(process.cwd(), chemin), "utf8");
const aplat = (texte: string) => texte.replace(/\s+/g, " ");

// ---------------------------------------------------------------------------
// Splunk
// ---------------------------------------------------------------------------

const evenement = JSON.parse(
  buildSplunkCimNdjson({
    tenant: { id: "t1", name: "Essai" },
    framework: { ref: "NIS2", title: "NIS2" } as unknown as FrameworkMapping,
    evidences: [
      {
        control_ref: "art-21-2-g",
        control_name: "Formation",
        category: "Formation",
        status: "partial",
        score: 0.57,
        artifacts: [],
      } as SiemEvidence,
    ],
    generatedAt: new Date("2026-12-01T06:00:00Z"),
  }).split("\n")[0],
) as { sourcetype: string; event: Record<string, unknown> };
const CHAMPS = new Set(Object.keys(evenement.event));

/** Noms du CIM de Splunk que portent nos champs (table des champs, CIM 8.8). */
const NOMS_DU_CIM = [
  "action",
  "app",
  "vendor_product",
  "severity",
  "severity_id",
  "signature",
  "signature_id",
];

const spl = lire("connectors/splunk/searches.spl");
const recherches = spl
  .split(/\n; -{20,}\n; \d+\. /)
  .slice(1)
  .map((bloc) => {
    const [titre] = bloc.split("\n");
    // La premiere ligne est le titre ; les lignes en ";" sont des notes.
    const corps = bloc
      .split("\n")
      .slice(1)
      .filter((l) => l.trim() && !l.startsWith(";"))
      .join("\n");
    return { titre, corps };
  });

/** Champs qu'une recherche lit dans les evenements (hors alias qu'elle cree). */
function champsLus(corps: string): string[] {
  const alias = new Set(
    [
      ...corps.matchAll(/\bas ([a-z_]+)/g),
      ...corps.matchAll(/\beval ([a-z_]+)\s*=/g),
    ].map((m) => m[1]),
  );
  const lus = new Set<string>();
  const ajouter = (nom: string) => {
    if (!alias.has(nom) && !nom.startsWith("_")) lus.add(nom);
  };
  for (const m of corps.matchAll(
    /\b(?:avg|latest|earliest|max|min|values)\(([a-z_]+)\)/g,
  ))
    ajouter(m[1]);
  for (const m of corps.matchAll(/\bby ([a-z_, ]+)/g))
    m[1].split(/[, ]+/).filter(Boolean).forEach(ajouter);
  for (const m of corps.matchAll(/\| table ([^\n|]+)/g))
    m[1].trim().split(/\s+/).forEach(ajouter);
  for (const m of corps.matchAll(
    /\b([a-z_]+)\s*(?:=|>=|<=|<|>)\s*"?[a-zA-Z0-9]/g,
  ))
    if (!["sourcetype", "earliest", "latest", "span"].includes(m[1]))
      ajouter(m[1]);
  return [...lus];
}

describe("Splunk : les recherches fournies", () => {
  it("sont sept, et chacune part du type de source que l'export pose", () => {
    expect(recherches).toHaveLength(7);
    expect(evenement.sourcetype).toBe("humanix:compliance:evidence");
    for (const r of recherches) {
      expect(r.corps, r.titre).toMatch(
        /^sourcetype="humanix:compliance:evidence"/,
      );
    }
  });

  it("ne lisent que des champs que l'export contient", () => {
    for (const r of recherches) {
      for (const champ of champsLus(r.corps)) {
        expect(CHAMPS.has(champ), `${r.titre} : champ ${champ}`).toBe(true);
      }
    }
    expect(CHAMPS.has("service")).toBe(false);
    for (const r of recherches) expect(r.corps).not.toMatch(/\bservice\b/);
  });

  it("classent le score sur l'echelle de l'export, de 0 a 1", () => {
    expect(evenement.event.compliance_score).toBe(0.57);
    const seuils = [...spl.matchAll(/avg_score < ([0-9.]+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(seuils).toEqual([0.4, 0.6, 0.8]);
  });

  it("la recherche de regression peut rendre quelque chose", () => {
    const regression = recherches.find((r) => /previous_status/.test(r.corps));
    expect(regression).toBeDefined();
    // Filtrer d'abord sur les non conformes interdisait de trouver un etat
    // precedent « compliant ».
    expect(regression!.corps.split("\n")[0]).not.toMatch(
      /severity_id|non_compliant/,
    );
    expect(regression!.corps).toMatch(
      /where current_status="non_compliant" AND previous_status="compliant"/,
    );
  });

  it("le fichier dit qu'aucune n'a ete lancee dans un Splunk", () => {
    expect(aplat(spl)).toContain("n'ont été lancées dans aucun Splunk");
  });
});

describe("Splunk : ce que disent la page, le README et le script", () => {
  const page = aplat(lire("app/integrations/splunk/page.tsx"));
  const readme = lire("connectors/splunk/README.md");
  const script = lire("connectors/splunk/humanix_splunk_connector.py");
  const textes = { page, readme, script };

  it("ne presentent plus notre format comme une version du CIM", () => {
    for (const [nom, texte] of Object.entries(textes)) {
      expect(texte, nom).not.toMatch(/Splunk CIM v1/);
      expect(texte, nom).not.toMatch(/Champs CIM exposés/);
    }
    // Le nom du format, lui, reste : c'est la valeur du parametre `format`.
    expect(script).toContain('"format": "splunk-cim-v1"');
    expect(lire("lib/siem-formatters.ts")).not.toMatch(
      /Splunk CIM v1|CIM Compliance/,
    );
  });

  it("la page range sous « noms du CIM » les seuls champs qui en portent un", () => {
    const tableau =
      /Champs de l'événement([\s\S]*?)<\/table>/.exec(page)?.[1] ?? "";
    const lignes = [
      ...tableau.matchAll(
        /<Field name="([a-z_]+)"[^>]*?cim(=\{(true|false)\})?/g,
      ),
    ];
    const annonces = lignes.map((m) => m[1]);
    expect(annonces.length).toBeGreaterThan(8);
    for (const champ of annonces) expect(CHAMPS.has(champ), champ).toBe(true);
    const ditsCim = lignes.filter((m) => m[3] !== "false").map((m) => m[1]);
    expect(ditsCim.sort()).toEqual([...NOMS_DU_CIM].sort());
  });

  it("ne promettent ni tableau de bord, ni temps reel, ni « zero polling »", () => {
    for (const [nom, texte] of Object.entries(textes)) {
      expect(texte, nom).not.toMatch(/zero polling/i);
      expect(texte, nom).not.toMatch(
        /dashboards? (et alertes )?prêts à l'emploi/i,
      );
      expect(texte, nom).not.toMatch(/temps quasi-réel/i);
      expect(texte, nom).not.toMatch(/Dashboard maturité humaine/i);
      expect(texte, nom).not.toMatch(/par BU \/ service/i);
    }
    expect(page).toContain("sept recherches à recopier");
    expect(page).toContain("essayé contre aucun Splunk réel");
    expect(readme).toContain("essayé contre aucun Splunk réel");
  });

  it("ne desactivent pas la verification du certificat et n'emploient pas un domaine d'autrui", () => {
    expect(page).not.toMatch(/curl -k/);
    expect(page).not.toContain("exemple.fr");
    expect(page).toContain("splunk.entreprise.example");
  });

  it("donnent le parcours de creation du jeton que Splunk documente, et l'adresse en Cloud", () => {
    for (const [nom, texte] of Object.entries(textes)) {
      expect(texte, nom).not.toContain("New Token");
      expect(texte, nom).toMatch(/Settings (→|>) Add Data/);
    }
    expect(readme).toContain("http-inputs-");
    expect(lire("connectors/splunk/.env.sample")).toContain("http-inputs-");
  });

  it("le message de refus d'offre nomme l'offre qui existe", () => {
    expect(script).not.toContain("Essentielle");
    expect(script).toMatch(/offre Pro/);
    expect(lire("lib/plans.ts")).toMatch(/api: "pro"/);
  });
});

// ---------------------------------------------------------------------------
// Microsoft Sentinel
// ---------------------------------------------------------------------------

describe("Sentinel : la table, ses colonnes et le classeur", () => {
  const script = lire("connectors/sentinel/humanix_sentinel_connector.py");
  const readme = lire("connectors/sentinel/README.md");
  const env = lire("connectors/sentinel/.env.sample");
  const classeurTexte = lire("connectors/sentinel/humanix-workbook.json");
  const classeur = JSON.parse(classeurTexte) as {
    items: { type: number; content: Record<string, unknown> }[];
  };
  const colonnes = [
    ...(
      /rows\.append\(\s*\{([\s\S]*?)\}\s*\)/.exec(script)?.[1] ?? ""
    ).matchAll(/"([A-Za-z_]+)":/g),
  ].map((m) => m[1]);

  it("les colonnes envoyees sont lues", () => {
    expect(colonnes).toContain("TimeGenerated");
    expect(colonnes).toContain("Score_d");
    expect(colonnes.length).toBe(11);
  });

  it("la table porte le meme nom partout", () => {
    for (const texte of [script, readme, env, classeurTexte]) {
      expect(texte).toContain("HumanixCompliance_CL");
      expect(texte).not.toMatch(/\bHumanix_CL\b/);
    }
  });

  it("le classeur ne lit que des colonnes que le script envoie", () => {
    const requetes = [...classeurTexte.matchAll(/"query": "([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(requetes.length).toBeGreaterThanOrEqual(5);
    for (const requete of requetes) {
      for (const m of requete.matchAll(
        /\b([A-Z][A-Za-z]+_(?:s|d)|TimeGenerated)\b/g,
      )) {
        expect(colonnes, `${m[1]} dans : ${requete.slice(0, 60)}`).toContain(
          m[1],
        );
      }
    }
  });

  it("la periode choisie dans le classeur s'applique a ses trois requetes", () => {
    const requetes = classeur.items.filter(
      (i) => typeof i.content?.query === "string",
    );
    expect(requetes).toHaveLength(3);
    for (const r of requetes) {
      expect(r.content.timeContextFromParameter, String(r.content.title)).toBe(
        "TimeRange",
      );
    }
    // Plus de duree ecrite en dur dans un titre.
    expect(classeurTexte).not.toMatch(/\(30j\)/);
  });

  it("un controle sans mesure n'est pas envoye avec un score de zero", () => {
    expect(script).not.toMatch(/float\(e\.get\("score", 0\)\)/);
    expect(script).toContain('"Score_d": score_of(e),');
    expect(script).toMatch(
      /def score_of\([\s\S]*?return float\(value\) if isinstance\(value, \(int, float\)\) and not isinstance\(value, bool\) else None/,
    );
  });

  it("le README annonce autant de variables que le script en exige", () => {
    const exigees = new Set(
      [...script.matchAll(/must_env\("([A-Z_]+)"\)/g)].map((m) => m[1]),
    );
    expect(exigees.size).toBe(8);
    expect(readme).toMatch(/renseigner les 8 variables/);
    for (const variable of exigees) expect(env).toContain(`${variable}=`);
  });

  it("le jeton est demande pour l'audience que Microsoft documente", () => {
    expect(script).toContain('"scope": "https://monitor.azure.com//.default",');
  });
});

describe("Sentinel : le parcours du portail tel que Microsoft le decrit", () => {
  const readme = lire("connectors/sentinel/README.md");
  const page = aplat(lire("app/integrations/sentinel/page.tsx"));
  const env = lire("connectors/sentinel/.env.sample");

  it("la table se cree a partir d'un fichier d'exemple, que le script sait ecrire", () => {
    expect(readme).not.toMatch(
      /\{ "name": "TimeGenerated", "type": "datetime" \}/,
    );
    expect(readme).toContain("--dry-run --output");
    expect(lire("connectors/sentinel/humanix_sentinel_connector.py")).toMatch(
      /parser\.add_argument\(\s*"--output",/,
    );
    expect(page).toContain("fichier d'exemple");
  });

  it("l'identifiant immuable se lit dans JSON View, pas dans Properties", () => {
    for (const texte of [readme, env, page]) {
      expect(texte).not.toMatch(/\(Properties\)/);
      expect(texte).toContain("JSON View");
    }
  });

  it("le menu s'appelle Microsoft Entra ID", () => {
    for (const texte of [readme, env, page]) {
      expect(texte).not.toMatch(/Azure AD/);
      expect(texte).toContain("Microsoft Entra ID");
    }
  });

  it("la regle de collecte n'est pas dite creee automatiquement", () => {
    for (const texte of [readme, page]) {
      expect(texte).not.toMatch(
        /crée automatiquement une DCR|créée automatiquement/,
      );
    }
  });

  it("disent que rien n'a ete essaye dans un espace de travail reel", () => {
    expect(readme).toMatch(/essayés? dans aucun espace de travail réel/);
    expect(page).toMatch(/essayés? dans aucun espace de travail réel/);
  });
});
