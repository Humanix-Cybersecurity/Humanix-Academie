// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests OSCAL v1.1.2 - Assessment Results Model.
// Critique : un OSCAL invalide est rejeté par les outils GRC tiers
// (Eramba, RegScale, OpenSCAP) → preuve perdue → audit raté chez le client.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import {
  buildOscalAssessmentResults,
  type OscalEvidence,
  type OscalTenant,
} from "./oscal";
import { FRAMEWORKS } from "./mapping-grc";

const tenant: OscalTenant = { id: "tenant_42", name: "ACME" };
const framework = FRAMEWORKS["ISO27001:2022"];
const generatedAt = new Date("2026-05-04T12:00:00Z");
const baseUrl = "https://api.humanix.example";

const evidence: OscalEvidence = {
  control_ref: "A.5.1",
  control_name: "Politiques",
  status: "compliant",
  score: 95,
  artifacts: [
    {
      type: "policy",
      name: "Charte cyber",
      url: "https://acme.fr/charte.pdf",
    },
  ],
};

describe("buildOscalAssessmentResults", () => {
  it("retourne la racine 'assessment-results' (modèle officiel OSCAL)", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    expect(out["assessment-results"]).toBeDefined();
  });

  it("inclut un UUID v4 valide pour le document racine", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as Record<string, unknown>;
    const uuid = ar.uuid as string;
    expect(uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("UUID est déterministe pour les mêmes inputs (export reproductible)", () => {
    const out1 = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    const out2 = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    expect((out1["assessment-results"] as any).uuid).toBe(
      (out2["assessment-results"] as any).uuid,
    );
  });

  it("expose oscal-version 1.1.2 dans metadata", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as any;
    expect(ar.metadata["oscal-version"]).toBe("1.1.2");
  });

  it("inclut les coordonnées Humanix (parties[0])", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as any;
    const parties = ar.metadata.parties as Array<Record<string, unknown>>;
    expect(parties).toHaveLength(1);
    expect(parties[0].name).toContain("Humanix");
    expect(parties[0].type).toBe("organization");
  });

  it("mappe statut compliant → 'satisfied' (vocabulaire OSCAL)", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [{ ...evidence, status: "compliant" }],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as any;
    const findings = ar.results[0].findings;
    expect(findings[0].target.status.state).toBe("satisfied");
  });

  it("mappe statut partial/non_compliant → 'not-satisfied'", () => {
    for (const status of ["partial", "non_compliant"] as const) {
      const out = buildOscalAssessmentResults({
        tenant,
        framework,
        evidences: [{ ...evidence, status }],
        generatedAt,
        baseUrl,
      });
      const ar = out["assessment-results"] as any;
      expect(ar.results[0].findings[0].target.status.state).toBe(
        "not-satisfied",
      );
    }
  });

  it("génère une observation par artifact qui a une URL", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [
        {
          ...evidence,
          artifacts: [
            { type: "policy", name: "Doc1", url: "https://x.fr/1.pdf" },
            { type: "policy", name: "Doc2" }, // sans url ni value → ignoré
            { type: "metric", name: "Métrique", value: 90, unit: "%" },
          ],
        },
      ],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as any;
    const observations = ar.results[0].observations;
    // Doc1 (url) + Métrique (value) = 2 observations, Doc2 (rien) ignoré
    expect(observations).toHaveLength(2);
  });

  it("relie chaque finding à ses observations (related-observations)", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    const ar = out["assessment-results"] as any;
    const finding = ar.results[0].findings[0];
    const obs = ar.results[0].observations[0];
    expect(finding["related-observations"][0]["observation-uuid"]).toBe(
      obs.uuid,
    );
  });

  it("est sérialisable en JSON sans cycle ni undefined", () => {
    const out = buildOscalAssessmentResults({
      tenant,
      framework,
      evidences: [evidence],
      generatedAt,
      baseUrl,
    });
    expect(() => JSON.stringify(out)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Liens du document
// ---------------------------------------------------------------------------

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Vrai si `chemin` est servi par une page ou une route de `app/`. */
function estServi(chemin: string): boolean {
  const segments = chemin
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean);
  const chercher = (dossier: string, reste: string[]): boolean => {
    if (reste.length === 0)
      return ["page.tsx", "route.ts"].some((f) =>
        existsSync(path.join(dossier, f)),
      );
    const [tete, ...suite] = reste;
    if (!existsSync(dossier)) return false;
    return readdirSync(dossier, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .some((e) => {
        if (e.name === tete) return chercher(path.join(dossier, e.name), suite);
        // Groupe de routes : n'apparait pas dans l'adresse.
        if (/^\(.*\)$/.test(e.name))
          return chercher(path.join(dossier, e.name), reste);
        // Segment dynamique : accepte n'importe quelle valeur.
        if (/^\[[^.\]]+\]$/.test(e.name))
          return chercher(path.join(dossier, e.name), suite);
        return false;
      });
  };
  return chercher(path.join(RACINE, "app"), segments);
}

/** Toutes les valeurs des proprietes `href` du document, ou qu'elles soient. */
function liens(valeur: unknown, trouves: string[] = []): string[] {
  if (Array.isArray(valeur)) for (const v of valeur) liens(v, trouves);
  else if (valeur && typeof valeur === "object")
    for (const [cle, v] of Object.entries(valeur)) {
      if (cle === "href" && typeof v === "string") trouves.push(v);
      else liens(v, trouves);
    }
  return trouves;
}

type Objet = Record<string, unknown>;
type Constat = Objet & {
  target: Objet & { "target-id": string; status: { state: string } };
  "related-observations"?: Array<{ "observation-uuid": string }>;
};
type Selection = Objet & {
  description: string;
  "include-controls"?: Array<{ "control-id": string }>;
  "exclude-controls"?: Array<{ "control-id": string }>;
};
type Resultat = Objet & {
  "local-definitions"?: Objet;
  "reviewed-controls": { "control-selections": Selection[] };
  observations?: Array<Objet & { uuid: string }>;
  findings?: Constat[];
};
type DocumentOscal = Objet & {
  metadata: { parties: Objet[] };
  "import-ap": { href: string; remarks: string };
  results: Resultat[];
  "back-matter": {
    resources: Array<
      Objet & {
        uuid: string;
        title: string;
        description: string;
        rlinks: Array<{ href: string; "media-type": string }>;
      }
    >;
  };
};

function construire(args: {
  tenant?: OscalTenant;
  framework?: (typeof FRAMEWORKS)[keyof typeof FRAMEWORKS];
  evidences?: OscalEvidence[];
  generatedAt?: Date;
}): DocumentOscal {
  return buildOscalAssessmentResults({
    tenant: args.tenant ?? tenant,
    framework: args.framework ?? framework,
    evidences: args.evidences ?? [evidence],
    generatedAt: args.generatedAt ?? generatedAt,
    baseUrl,
  })["assessment-results"] as DocumentOscal;
}

function document(evidences: OscalEvidence[] = [evidence]): DocumentOscal {
  return construire({ evidences });
}

describe("le verificateur de liens de ce fichier", () => {
  it("reconnait une page, une route, et refuse un chemin absent", () => {
    expect(estServi("/")).toBe(true);
    expect(estServi("/integrations/api")).toBe(true);
    expect(estServi("/api/v1/evidence-export?framework=NIS2")).toBe(true);
    expect(estServi("/api/v1/oscal-component-definition/nis2")).toBe(false);
    expect(estServi("/integrations/nexiste-pas")).toBe(false);
  });

  it("trouve les liens a toute profondeur", () => {
    expect(
      liens({ a: [{ href: "x" }], b: { c: { href: "y" } }, href: 3 }),
    ).toEqual(["x", "y"]);
  });
});

// Le modele exige `import-ap`, le lien vers le plan d'evaluation. Humanix
// n'en publie aucun au format OSCAL. Avant : le lien visait
// /api/v1/oscal-component-definition/<referentiel>, route qui n'a jamais
// existe (404), et une « component definition » n'est de toute facon pas un
// plan d'evaluation. Le lien designe maintenant, dans le document meme, la
// ressource qui decrit la methode, et le document dit qu'il n'y a pas de plan.
describe("import-ap : aucun plan d'evaluation OSCAL, et le document le dit", () => {
  it("aucun lien du document ne vise une page ou une route absente du service", () => {
    const versLeService = liens(document()).filter((l) =>
      l.startsWith(baseUrl),
    );
    expect(versLeService.length).toBeGreaterThan(0);
    for (const lien of versLeService)
      expect(estServi(lien.slice(baseUrl.length)), lien).toBe(true);
  });

  it("n'a que les deux proprietes que le modele admet", () => {
    expect(Object.keys(document()["import-ap"]).sort()).toEqual([
      "href",
      "remarks",
    ]);
  });

  it("designe une ressource du document, dans back-matter", () => {
    const ar = document();
    const { href } = ar["import-ap"];
    expect(href).toMatch(
      /^#[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(ar["back-matter"].resources.map((r) => r.uuid)).toContain(
      href.slice(1),
    );
  });

  it("dit en clair qu'il n'existe pas de plan d'evaluation au format OSCAL", () => {
    const ar = document();
    const ressource = ar["back-matter"].resources[0];
    for (const texte of [ar["import-ap"].remarks, ressource.description])
      expect(texte).toMatch(/pas de plan d'évaluation au format OSCAL/);
  });

  it("la ressource decrit la methode et renvoie a une page servie", () => {
    const ressource = document()["back-matter"].resources[0];
    expect(ressource.title).toContain(framework.title);
    expect(ressource.rlinks).toHaveLength(1);
    const { href } = ressource.rlinks[0];
    expect(href.startsWith(`${baseUrl}/`)).toBe(true);
    expect(estServi(href.slice(baseUrl.length)), href).toBe(true);
    expect(ressource.rlinks[0]["media-type"]).toBe("text/html");
  });

  it("la ressource garde le meme identifiant d'un export a l'autre", () => {
    const plusTard = construire({
      tenant: { id: "autre", name: "Autre" },
      generatedAt: new Date("2027-01-01T00:00:00Z"),
    });
    expect(plusTard["import-ap"].href).toBe(document()["import-ap"].href);
    // ... et change avec le referentiel : la methode n'est pas la meme.
    const nis2 = construire({ framework: FRAMEWORKS.NIS2, evidences: [] });
    expect(nis2["import-ap"].href).not.toBe(document()["import-ap"].href);
  });
});

// ---------------------------------------------------------------------------
// Conformite au modele officiel (NIST, OSCAL 1.1.2, Assessment Results)
// ---------------------------------------------------------------------------
//
// Les listes ci-dessous sont recopiees du schema JSON officiel
// (oscal_assessment-results_schema.json, version 1.1.2), ou ces objets sont
// fermes : toute autre propriete rend le document invalide. Avant, le
// document annoncait la version 1.1.2 et le schema le refusait pour quatre
// raisons : le lien `import-ap`, un tableau `telephone-numbers` vide, un bloc
// `local-definitions.assessment-subjects` que le modele ne connait pas a cet
// endroit, et deux etats de constat hors de l'enumeration.

const ADMIS = {
  racine: [
    "uuid",
    "metadata",
    "import-ap",
    "local-definitions",
    "results",
    "back-matter",
  ],
  resultat: [
    "uuid",
    "title",
    "description",
    "start",
    "end",
    "props",
    "links",
    "local-definitions",
    "reviewed-controls",
    "attestations",
    "assessment-log",
    "observations",
    "risks",
    "findings",
    "remarks",
  ],
  definitionsLocalesDuResultat: [
    "components",
    "inventory-items",
    "users",
    "assessment-assets",
    "tasks",
  ],
  selection: [
    "description",
    "props",
    "links",
    "include-all",
    "include-controls",
    "exclude-controls",
    "remarks",
  ],
  constat: [
    "uuid",
    "title",
    "description",
    "props",
    "links",
    "origins",
    "target",
    "implementation-statement-uuid",
    "related-observations",
    "related-risks",
    "remarks",
  ],
  cible: [
    "type",
    "target-id",
    "title",
    "description",
    "props",
    "links",
    "status",
    "implementation-status",
    "remarks",
  ],
  observation: [
    "uuid",
    "title",
    "description",
    "props",
    "links",
    "methods",
    "types",
    "origins",
    "subjects",
    "relevant-evidence",
    "collected",
    "expires",
    "remarks",
  ],
  partie: [
    "uuid",
    "type",
    "name",
    "short-name",
    "external-ids",
    "props",
    "links",
    "email-addresses",
    "telephone-numbers",
    "addresses",
    "location-uuids",
    "member-of-organizations",
    "remarks",
  ],
  ressource: [
    "uuid",
    "title",
    "description",
    "props",
    "document-ids",
    "citation",
    "rlinks",
    "base64",
    "remarks",
  ],
};
const ETATS_ADMIS = ["satisfied", "not-satisfied"];
// Motif du type « token » du modele : identifiants de controle et de cible.
const JETON = /^(\p{L}|_)(\p{L}|\p{N}|[.\-_])*$/u;

/** Chemins de tous les tableaux vides du document. */
function tableauxVides(valeur: unknown, chemin = "$"): string[] {
  if (Array.isArray(valeur))
    return valeur.length === 0
      ? [chemin]
      : valeur.flatMap((v, i) => tableauxVides(v, `${chemin}[${i}]`));
  if (valeur && typeof valeur === "object")
    return Object.entries(valeur).flatMap(([cle, v]) =>
      tableauxVides(v, `${chemin}.${cle}`),
    );
  return [];
}

const preuve = (
  ref: string,
  status: OscalEvidence["status"],
  artifacts: OscalEvidence["artifacts"] = [],
): OscalEvidence => ({
  control_ref: ref,
  control_name: `Contrôle ${ref}`,
  status,
  artifacts,
});

// Les cas qui rendaient le document invalide sans que les tests le voient :
// aucune preuve, des preuves sans piece jointe, que des controles non evalues.
const CAS: Array<[string, OscalEvidence[]]> = [
  ["une preuve complete", [evidence]],
  ["aucune preuve", []],
  ["des preuves sans piece", [preuve("A.5.1", "partial")]],
  [
    "que des controles non evalues",
    [preuve("A.5.1", "not_assessed"), preuve("A.6.3", "not_assessed")],
  ],
  [
    "les quatre statuts",
    [
      preuve("A.5.1", "compliant", [
        { type: "metric", name: "Taux", value: 90, unit: "%" },
      ]),
      preuve("A.6.3", "partial"),
      preuve("A.6.8", "non_compliant", [
        { type: "document", name: "Journal", url: `${baseUrl}/admin/audit` },
      ]),
      preuve("A.8.7", "not_assessed", [
        { type: "metric", name: "Taux", value: 10, unit: "%" },
      ]),
    ],
  ],
];

describe("conformite au modele OSCAL 1.1.2", () => {
  it("le verificateur de tableaux vides en trouve a toute profondeur", () => {
    expect(tableauxVides({ a: [], b: [{ c: [] }, { d: [1] }] })).toEqual([
      "$.a",
      "$.b[0].c",
    ]);
  });

  describe.each(CAS)("%s", (_nom, evidences) => {
    const ar = document(evidences);
    const resultat = ar.results[0];

    it("aucun tableau vide : le modele en exige au moins un element", () => {
      expect(tableauxVides(ar)).toEqual([]);
    });

    it("aucune propriete que le modele n'admet pas", () => {
      const controler = (objet: object, admis: string[], ou: string) => {
        for (const cle of Object.keys(objet))
          expect(admis, `${ou} : ${cle}`).toContain(cle);
      };
      controler(ar, ADMIS.racine, "racine");
      controler(resultat, ADMIS.resultat, "resultat");
      controler(
        resultat["local-definitions"] ?? {},
        ADMIS.definitionsLocalesDuResultat,
        "definitions locales",
      );
      for (const p of ar.metadata.parties) controler(p, ADMIS.partie, "partie");
      for (const r of ar["back-matter"].resources)
        controler(r, ADMIS.ressource, "ressource");
      for (const s of resultat["reviewed-controls"]["control-selections"])
        controler(s, ADMIS.selection, "selection");
      for (const o of resultat.observations ?? [])
        controler(o, ADMIS.observation, "observation");
      for (const f of resultat.findings ?? []) {
        controler(f, ADMIS.constat, "constat");
        controler(f.target, ADMIS.cible, "cible");
        expect(Object.keys(f.target.status)).toEqual(["state"]);
      }
    });

    it("un constat n'a que l'un des deux etats du modele", () => {
      for (const f of resultat.findings ?? [])
        expect(ETATS_ADMIS).toContain(f.target.status.state);
    });

    it("un constat par controle evalue, aucun pour un controle non evalue", () => {
      const evalues = evidences.filter((e) => e.status !== "not_assessed");
      expect(
        (resultat.findings ?? []).map((f) => f.target["target-id"]),
      ).toEqual(evalues.map((e) => e.control_ref));
    });

    it("les controles revus sont ceux de l'export, non evalues a part", () => {
      const selection = resultat["reviewed-controls"]["control-selections"];
      expect(selection).toHaveLength(1);
      const ids = (cle: "include-controls" | "exclude-controls") =>
        (selection[0][cle] ?? []).map((c) => c["control-id"]);
      expect(ids("include-controls")).toEqual(
        evidences
          .filter((e) => e.status !== "not_assessed")
          .map((e) => e.control_ref),
      );
      expect(ids("exclude-controls")).toEqual(
        evidences
          .filter((e) => e.status === "not_assessed")
          .map((e) => e.control_ref),
      );
      for (const id of [...ids("include-controls"), ...ids("exclude-controls")])
        expect(id).toMatch(JETON);
    });

    it("chaque observation liee existe dans le document", () => {
      const connues = (resultat.observations ?? []).map((o) => o.uuid);
      for (const f of resultat.findings ?? [])
        for (const lien of f["related-observations"] ?? [])
          expect(connues).toContain(lien["observation-uuid"]);
    });
  });

  it("dit pourquoi des controles sont exclus, et seulement s'il y en a", () => {
    const description = (evidences: OscalEvidence[]) =>
      document(evidences).results[0]["reviewed-controls"][
        "control-selections"
      ][0].description;
    expect(description([preuve("A.5.1", "not_assessed")])).toMatch(
      /n'ont pas pu être évalués/,
    );
    expect(description([preuve("A.5.1", "compliant")])).not.toMatch(/exclus/);
  });

  it("garde l'observation d'un controle non evalue : mesuree, pas jugee", () => {
    const ar = document([
      preuve("A.8.7", "not_assessed", [
        { type: "metric", name: "Taux", value: 10, unit: "%" },
      ]),
    ]);
    expect(ar.results[0].observations).toHaveLength(1);
    expect(ar.results[0]).not.toHaveProperty("findings");
  });

  it("tous les identifiants de controle des referentiels sont des jetons", () => {
    for (const f of Object.values(FRAMEWORKS))
      for (const c of f.controls) expect(c.ref, f.ref).toMatch(JETON);
  });
});
