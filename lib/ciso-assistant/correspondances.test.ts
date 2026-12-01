// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les bibliotheques de correspondance pour CISO Assistant
// (connectors/ciso-assistant-frameworks) visent des noeuds qui EXISTENT en
// amont et qui sont EVALUABLES.
//
// Deux fichiers sur cinq visaient des identifiants faux :
//   - ISO 27001 : les mesures de l'annexe A s'ecrivent "a.5.24", pas "5.24".
//     Neuf lignes tombaient sur un article de la norme sans rapport (la
//     sensibilisation, A.6.3, sur "6.3 Planning for changes").
//   - RGPD : "art-32" n'existe pas ; "article-32" existe mais n'est qu'un
//     noeud de regroupement, que CISO Assistant n'evalue pas.
// CISO Assistant charge une telle bibliotheque sans rien dire : seul un test
// le voit.
//
// Reference : connectors/ciso-assistant-frameworks/amont/*.tsv, la liste des
// noeuds de chaque referentiel dans intuitem/ciso-assistant-community a
// l'etiquette v4.3.5 (identifiants seuls, fabriques depuis les bibliotheques
// amont ; meme liste a v3.16.3).

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DOSSIER = join(process.cwd(), "connectors/ciso-assistant-frameworks");
const lire = (nom: string) => readFileSync(join(DOSSIER, nom), "utf8");

/** Noeuds amont d'un referentiel : URN -> evaluable ? */
function amont(bibliotheque: string): Map<string, boolean> {
  const noeuds = new Map<string, boolean>();
  for (const ligne of lire(`amont/${bibliotheque}.tsv`).split("\n")) {
    if (!ligne || ligne.startsWith("#")) continue;
    const [urn, nature] = ligne.split("\t");
    noeuds.set(urn, nature === "E");
  }
  return noeuds;
}

const catalogue = new Set(
  [
    ...lire("humanix-awareness-catalog-v1.yaml").matchAll(
      /^\s*- urn: (urn:humanix:risk:req_node:\S+)$/gm,
    ),
  ].map((m) => m[1]),
);

type Ligne = { source: string; cible: string; relation: string; n: number };

function correspondance(fichier: string) {
  const texte = lire(fichier);
  const lignes: Ligne[] = [];
  const motif =
    /- source_requirement_urn: (\S+)\n\s+target_requirement_urn: (\S+)\n\s+relationship: (\S+)/g;
  for (const m of texte.matchAll(motif)) {
    lignes.push({
      source: m[1],
      cible: m[2],
      relation: m[3],
      n: texte.slice(0, m.index).split("\n").length,
    });
  }
  const dependances = [
    ...(/^dependencies:\n((?:\s+- \S+\n)+)/m.exec(texte)?.[1] ?? "").matchAll(
      /- (\S+)/g,
    ),
  ].map((m) => m[1]);
  return { texte, lignes, dependances };
}

const FICHIERS: [fichier: string, bibliotheque: string, lignes: number][] = [
  ["mapping-humanix-awareness-to-iso27001-2022.yaml", "iso27001-2022", 30],
  ["mapping-humanix-awareness-to-gdpr.yaml", "gdpr", 13],
  [
    "mapping-humanix-awareness-to-anssi-guide-hygiene.yaml",
    "anssi-guide-hygiene",
    15,
  ],
  ["mapping-humanix-awareness-to-nis2-directive.yaml", "nis2-directive", 18],
  ["mapping-humanix-awareness-to-nist-csf-2.0.yaml", "nist-csf-2.0", 10],
];

describe("les fichiers de correspondance sont tous connus de ce test", () => {
  it("cinq fichiers, cinq listes amont", () => {
    const presents = readdirSync(DOSSIER).filter((f) =>
      f.startsWith("mapping-"),
    );
    expect(presents.sort()).toEqual(FICHIERS.map(([f]) => f).sort());
    expect(readdirSync(join(DOSSIER, "amont")).sort()).toEqual(
      FICHIERS.map(([, b]) => `${b}.tsv`).sort(),
    );
  });

  it("le catalogue des modules est lu", () => {
    expect(catalogue.size).toBeGreaterThan(20);
  });

  it.each(FICHIERS)("%s : la liste amont est lue", (_fichier, bibliotheque) => {
    const noeuds = amont(bibliotheque);
    expect(noeuds.size).toBeGreaterThan(10);
    expect([...noeuds.values()].some((e) => e)).toBe(true);
    expect([...noeuds.values()].some((e) => !e)).toBe(true);
  });
});

describe.each(FICHIERS)("%s", (fichier, bibliotheque, attendues) => {
  const { lignes, dependances } = correspondance(fichier);
  const noeuds = amont(bibliotheque);

  it(`porte ${attendues} lignes`, () => {
    expect(lignes).toHaveLength(attendues);
  });

  it("depend du catalogue et de la bibliotheque amont", () => {
    expect(dependances).toEqual([
      "urn:humanix:risk:library:humanix-awareness-catalog-v1",
      `urn:intuitem:risk:library:${bibliotheque}`,
    ]);
  });

  it("chaque source est un module du catalogue", () => {
    for (const l of lignes) {
      expect(catalogue.has(l.source), `ligne ${l.n} : ${l.source}`).toBe(true);
    }
  });

  it("chaque cible existe en amont", () => {
    for (const l of lignes) {
      expect(noeuds.has(l.cible), `ligne ${l.n} : ${l.cible}`).toBe(true);
    }
  });

  it("chaque cible est un noeud evaluable, pas un regroupement", () => {
    for (const l of lignes) {
      expect(noeuds.get(l.cible), `ligne ${l.n} : ${l.cible}`).toBe(true);
    }
  });

  it("aucune ligne en double, et une relation connue de CISO Assistant", () => {
    const vues = new Set<string>();
    for (const l of lignes) {
      const cle = `${l.source} -> ${l.cible}`;
      expect(vues.has(cle), `doublon ligne ${l.n} : ${cle}`).toBe(false);
      vues.add(cle);
      expect(["equal", "intersect", "subset", "superset"]).toContain(
        l.relation,
      );
    }
  });
});

describe("ISO 27001 : les mesures de l'annexe A, pas les articles de la norme", () => {
  const { texte, lignes } = correspondance(
    "mapping-humanix-awareness-to-iso27001-2022.yaml",
  );

  it("toutes les cibles sont des mesures de l'annexe A (a.N.N)", () => {
    for (const l of lignes) {
      expect(l.cible, `ligne ${l.n}`).toMatch(
        /^urn:intuitem:risk:req_node:iso27001-2022:a\.[5-8]\.\d{1,2}$/,
      );
    }
  });

  it("le coeur du fichier vise la sensibilisation (A.6.3), en equal", () => {
    const coeur = lignes.filter((l) => l.cible.endsWith(":a.6.3"));
    expect(coeur).toHaveLength(5);
    expect(coeur.every((l) => l.relation === "equal")).toBe(true);
    // "6.3" tout court est "Planning for changes" : plus jamais vise.
    expect(lignes.some((l) => l.cible.endsWith("iso27001-2022:6.3"))).toBe(
      false,
    );
  });

  it("chaque commentaire de mesure annonce la cible qui le suit", () => {
    // "# A.5.24 - ..." doit etre suivi de lignes vers a.5.24.
    const blocs = texte.split(/\n\s*# A\./).slice(1);
    expect(blocs.length).toBeGreaterThan(10);
    for (const bloc of blocs) {
      const mesure = /^(\d\.\d{1,2})/.exec(bloc)?.[1];
      const cibles = [
        ...bloc.matchAll(/target_requirement_urn: \S+:(a\.\d\.\d{1,2})\n/g),
      ].map((m) => m[1]);
      expect(cibles.length, `A.${mesure}`).toBeGreaterThan(0);
      for (const cible of cibles) expect(cible).toBe(`a.${mesure}`);
    }
  });

  it("la description ne dit plus « intersect » seulement", () => {
    expect(lignes.filter((l) => l.relation === "equal").length).toBe(11);
    expect(texte).not.toMatch(
      /relation `?intersect`? uniquement|intersect seulement/i,
    );
  });
});

describe("RGPD : des alineas evaluables, pas des articles entiers", () => {
  const { texte, lignes } = correspondance(
    "mapping-humanix-awareness-to-gdpr.yaml",
  );

  it("plus aucun identifiant art-N ni article-N", () => {
    expect(texte).not.toMatch(/gdpr:art-\d/);
    expect(texte).not.toMatch(/target_requirement_urn: \S+gdpr:article-\d/);
  });

  it("l'article 39 n'est plus vise : aucun de ses noeuds n'est evaluable", () => {
    const noeuds = amont("gdpr");
    const article39 = [...noeuds].filter(([urn]) =>
      /gdpr:(article-39|39\.)/.test(urn),
    );
    expect(article39.length).toBeGreaterThan(5);
    expect(article39.every(([, evaluable]) => !evaluable)).toBe(true);
    expect(lignes.some((l) => /gdpr:(article-)?39/.test(l.cible))).toBe(false);
    expect(texte).toMatch(
      /article 39[^\n]*n'est pas évaluable|aucun nœud évaluable/i,
    );
  });

  it("chaque commentaire d'article annonce l'article de la cible", () => {
    const blocs = texte.split(/\n\s*# Art\. /).slice(1);
    expect(blocs.length).toBe(6);
    for (const bloc of blocs) {
      const article = /^(\d+)/.exec(bloc)?.[1];
      const cibles = [
        ...bloc.matchAll(/target_requirement_urn: \S+gdpr:(\d+)\.\S+\n/g),
      ].map((m) => m[1]);
      expect(cibles.length, `Art. ${article}`).toBeGreaterThan(0);
      for (const cible of cibles) expect(cible).toBe(article);
    }
  });
});

describe("NIS2 : seulement l'article 21, le seul que porte la bibliotheque amont", () => {
  const { texte, lignes } = correspondance(
    "mapping-humanix-awareness-to-nis2-directive.yaml",
  );

  it("toutes les cibles sont des points de l'article 21, paragraphe 2", () => {
    for (const l of lignes) {
      expect(l.cible, `ligne ${l.n}`).toMatch(/nis2-directive:21\.2\.[a-j]$/);
    }
  });

  it("la bibliotheque amont n'a aucun noeud pour l'article 23, et le fichier le dit", () => {
    expect(
      [...amont("nis2-directive").keys()].some((u) => /:23(\.|$)/.test(u)),
    ).toBe(false);
    expect(texte).toMatch(
      /article 23[^\n]*(absent|pas de nœud|n'a pas de nœud)/i,
    );
  });
});

describe("le README des bibliotheques", () => {
  const readme = lire("README.md");

  it("ne se connecte plus par mot de passe et envoie le nom du fichier", () => {
    expect(readme).not.toContain("/api/iam/login/");
    expect(readme).toContain("Authorization: Token");
    expect(readme).toMatch(/Content-Disposition: attachment; filename=/);
  });

  it("dit ou proposer une contribution, et que rien n'a ete charge dans une instance", () => {
    expect(readme).not.toContain("intuitem/risk-libraries");
    expect(readme).toContain("intuitem/ciso-assistant-community");
    expect(readme).toMatch(/n'ont été chargées dans aucune instance/);
  });

  it("annonce les cinq correspondances du dossier et le bon nombre de modules", () => {
    for (const [fichier] of FICHIERS) expect(readme).toContain(fichier);
    expect(readme).toContain(`${catalogue.size} modules`);
  });
});
