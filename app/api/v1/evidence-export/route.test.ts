// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Test de CONTRAT de la route d'export : parametres acceptes ou refuses, et
// ce que le journal retient. Le calcul des preuves est teste dans
// lib/grc-metrics.test.ts et lib/mapping-grc.test.ts ; la forme des reponses
// dans lib/openapi/spec.test.ts.

import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
vi.mock("@/lib/api-auth", () => ({
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));

const webhook = vi.fn();
vi.mock("@/lib/webhooks/dispatcher", () => ({
  fireWebhook: (...a: unknown[]) => webhook(...a),
}));

vi.mock("@/lib/grc-metrics", async (original) => ({
  ...(await original<typeof import("@/lib/grc-metrics")>()),
  computeGrcMetrics: async () => ({
    tenantScore: 0.5,
    completionRate: 0.5,
    phishingReportRate: 0,
    totalUsers: 2,
    activeUsers: 1,
    totalEpisodes: 4,
    completedEpisodes: 4,
    certificatesCount: 0,
    marketplaceModulesActive: 0,
    modulesBySlug: {},
    modulesByCategory: {},
    prescribedSeasons: {},
    strongAuth: { activeAccounts: 3, strongAccounts: 0, rate: 0 },
  }),
}));

const journal = vi.fn();
// Les traces que l'organisation a laissees de ses pieces : date
// d'acceptation des CGV (qui emportent le contrat de sous-traitance depuis
// leur version 1.1), contrat signe hors du produit et note par l'operateur,
// etape « registre » de son parcours RGPD. Vides par defaut.
const traces = vi.hoisted(() => ({
  cgv: null as { cgvVersion: string; cgvAcceptedAt: Date } | null,
  contrat: null as { dpaSignedAt: Date; dpaReference: string } | null,
  registre: null as string | null,
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      findUnique: async () => ({
        id: "t1",
        name: "Essai",
        slug: "essai",
        cgvVersion: traces.cgv?.cgvVersion ?? null,
        cgvAcceptedAt: traces.cgv?.cgvAcceptedAt ?? null,
        dpaSignedAt: traces.contrat?.dpaSignedAt ?? null,
        dpaReference: traces.contrat?.dpaReference ?? null,
      }),
    },
    etapeConformiteTenant: {
      findUnique: async () =>
        traces.registre ? { statut: traces.registre } : null,
    },
    event: {
      create: (a: unknown) => {
        journal(a);
        return Promise.resolve({});
      },
    },
  },
}));

import { buildCisoBundle } from "@/lib/ciso-assistant/build-bundle";
import { computeAllFrameworksCoverage } from "@/lib/conformite/coverage";
import {
  ancreExiste,
  estServi,
} from "@/lib/conformite/pages-servies.test-util";
import { SUPPORTED_FRAMEWORKS } from "@/lib/mapping-grc";
import { GET } from "./route";

function appeler(requete: string) {
  return GET(
    new Request(`http://test/api/v1/evidence-export${requete}`, {
      headers: { authorization: "Bearer hxa_x" },
    }),
  );
}

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue({ ok: true, tenantId: "t1", apiKeyId: "k1" });
  journal.mockReset();
  webhook.mockReset();
  webhook.mockResolvedValue(undefined);
  traces.cgv = null;
  traces.contrat = null;
  traces.registre = null;
});

type Preuve = {
  control_ref: string;
  status: string;
  scope_note?: string;
  artifacts: { name: string; url?: string }[];
};
async function preuves(requete: string) {
  const res = await appeler(requete);
  expect(res.status).toBe(200);
  const corps = (await res.json()) as {
    evidences: Preuve[];
    summary: Record<string, number>;
  };
  const parRef = new Map(corps.evidences.map((e) => [e.control_ref, e]));
  return { ...corps, de: (ref: string) => parRef.get(ref)! };
}

describe("GET /api/v1/evidence-export", () => {
  it("400 sans referentiel, avec la liste de ceux qui sont acceptes", async () => {
    const res = await appeler("");
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string; supported: string[] };
    expect(j.error).toBe("missing_parameter");
    expect(j.supported).toContain("NIS2");
  });

  it("400 sur un referentiel ou un format inconnu, sans rien journaliser", async () => {
    expect((await appeler("?framework=GDPR")).status).toBe(400);
    expect((await appeler("?framework=NIS2&format=humanix-v1")).status).toBe(
      400,
    );
    expect(journal).not.toHaveBeenCalled();
    expect(webhook).not.toHaveBeenCalled();
  });

  it("journalise chaque export reussi et previent les webhooks", async () => {
    const res = await appeler("?framework=NIS2");
    expect(res.status).toBe(200);
    expect(journal).toHaveBeenCalledTimes(1);
    expect(journal.mock.calls[0][0]).toMatchObject({
      data: {
        tenantId: "t1",
        type: "evidence.exported",
        payload: {
          framework: "NIS2",
          format: "ciso-assistant-v1",
          api_key_id: "k1",
        },
      },
    });
    expect(webhook).toHaveBeenCalledWith(
      "t1",
      "evidence.exported",
      expect.objectContaining({ framework: "NIS2" }),
    );
  });

  it("controls ne rend que les controles demandes", async () => {
    const res = await appeler("?framework=NIS2&controls=art-21-2-g");
    const j = (await res.json()) as { evidences: { control_ref: string }[] };
    expect(j.evidences.map((e) => e.control_ref)).toEqual(["art-21-2-g"]);
  });

  it("n'a pas de parametre since : il ne filtrait rien", async () => {
    // Avant : la route lisait `since`, repondait 400 s'il etait illisible et
    // le recopiait dans le journal, mais rendait le meme export avec ou sans.
    // Un export est un instantane : ses preuves n'ont pas de date a filtrer.
    const sans = (await (await appeler("?framework=NIS2")).json()) as {
      evidences: unknown[];
    };
    const avec = await appeler("?framework=NIS2&since=hier");
    expect(avec.status).toBe(200);
    expect(((await avec.json()) as typeof sans).evidences).toEqual(
      sans.evidences,
    );
    const charge = journal.mock.calls.at(-1)?.[0] as {
      data: { payload: Record<string, unknown> };
    };
    expect(charge.data.payload).not.toHaveProperty("since");
  });

  it("oscal-v1 : les memes controles evalues que l'export JSON", async () => {
    // Le document OSCAL n'a que deux etats de constat. Un controle non
    // evalue n'y a donc pas de constat : il est cite parmi les exclus.
    type Preuve = { control_ref: string; status: string };
    const { evidences } = (await (await appeler("?framework=NIS2")).json()) as {
      evidences: Preuve[];
    };
    const refs = (garder: (e: Preuve) => boolean) =>
      evidences.filter(garder).map((e) => e.control_ref);
    const evalues = refs((e) => e.status !== "not_assessed");
    const nonEvalues = refs((e) => e.status === "not_assessed");
    expect(evalues.length).toBeGreaterThan(0);
    expect(nonEvalues.length).toBeGreaterThan(0);

    const res = await appeler("?framework=NIS2&format=oscal-v1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/oscal+json");
    const document = (await res.json()) as {
      "assessment-results": {
        "import-ap": { href: string };
        results: Array<{
          findings: Array<{ target: { "target-id": string } }>;
          "reviewed-controls": {
            "control-selections": Array<
              Record<
                "include-controls" | "exclude-controls",
                Array<{ "control-id": string }>
              >
            >;
          };
        }>;
      };
    };
    const [resultat] = document["assessment-results"].results;
    const [selection] = resultat["reviewed-controls"]["control-selections"];
    expect(resultat.findings.map((f) => f.target["target-id"])).toEqual(
      evalues,
    );
    expect(selection["include-controls"].map((c) => c["control-id"])).toEqual(
      evalues,
    );
    expect(selection["exclude-controls"].map((c) => c["control-id"])).toEqual(
      nonEvalues,
    );
    // Le lien vers le plan d'evaluation ne vise plus une route du service
    // (/api/v1/oscal-component-definition n'a jamais existe).
    expect(document["assessment-results"]["import-ap"].href).toMatch(/^#/);
    expect(JSON.stringify(document)).not.toContain(
      "oscal-component-definition",
    );
  });

  // -------------------------------------------------------------------------
  // Pieces que Humanix ne produit pas : contrat de sous-traitance et registre
  // -------------------------------------------------------------------------
  // Avant : leurs adresses menaient a /dpa et /registre-traitements (404 en
  // production), et les controles qui n'avaient qu'elles etaient declares
  // conformes chez tout le monde.

  it("RGPD sans aucune trace : le contrat et le registre ne valent pas preuve", async () => {
    const { de, summary } = await preuves("?framework=RGPD");
    for (const ref of ["art-5", "art-28", "art-30"])
      expect(de(ref).status, ref).toBe("not_assessed");
    expect(de("art-28").scope_note).toContain(
      "ni acceptation en ligne ni signature enregistrée",
    );
    expect(de("art-30").scope_note).toContain("non renseignée");
    // Sept controles. Restent evalues, et conformes, les deux dont Humanix
    // produit la piece : le journal d'audit (art-25) et la procedure
    // d'incident (art-33). Avant, cinq etaient dits conformes.
    expect(summary).toMatchObject({
      total_controls: 7,
      assessed_controls: 2,
      compliant: 2,
    });
    expect(de("art-25").status).toBe("compliant");
    expect(de("art-33").status).toBe("compliant");
  });

  it("RGPD avec les traces : le statut suit ce que l'organisation a fait", async () => {
    traces.cgv = {
      cgvVersion: "1.1",
      cgvAcceptedAt: new Date("2026-10-01T08:00:00Z"),
    };
    traces.registre = "en_cours";
    const { de } = await preuves("?framework=RGPD");
    expect(de("art-28").status).toBe("compliant");
    expect(de("art-28").scope_note).toContain(
      "accepté avec les CGV (version 1.1) le 01/10/2026",
    );
    expect(de("art-30").status).toBe("partial");
    expect(de("art-5").status).toBe("partial");
    traces.registre = "fait";
    expect((await preuves("?framework=RGPD")).de("art-30").status).toBe(
      "compliant",
    );
  });

  it("RGPD avec un contrat signe hors du produit : conforme, et la note dit lequel", async () => {
    traces.contrat = {
      dpaSignedAt: new Date("2026-08-17T00:00:00Z"),
      dpaReference: "DPA-2026-003",
    };
    const { de } = await preuves("?framework=RGPD");
    expect(de("art-28").status).toBe("compliant");
    expect(de("art-28").scope_note).toContain(
      "signé le 17/08/2026, hors du produit (référence : DPA-2026-003)",
    );
  });

  it("RGPD avec des CGV d'avant la 1.1 seulement : le contrat reste non evalue", async () => {
    traces.cgv = {
      cgvVersion: "1.0",
      cgvAcceptedAt: new Date("2026-08-17T10:00:00Z"),
    };
    const { de } = await preuves("?framework=RGPD");
    expect(de("art-28").status).toBe("not_assessed");
    expect(de("art-28").scope_note).toContain(
      "prévoyaient un contrat signé à part",
    );
  });

  it("un controle que sa note dit hors perimetre n'est plus exporte comme conforme", async () => {
    // ANSSI M9, M19, M22, M25 : aucun artefact, « Hors scope Humanix ».
    traces.cgv = { cgvVersion: "1.1", cgvAcceptedAt: new Date() };
    traces.registre = "fait";
    const { de } = await preuves("?framework=ANSSI-HG");
    for (const ref of ["M9", "M19", "M22", "M25"]) {
      expect(de(ref).artifacts, ref).toEqual([]);
      expect(de(ref).scope_note, ref).toMatch(/^Hors scope/);
      expect(de(ref).status, ref).toBe("not_assessed");
    }
  });

  it("dans tous les formats, aucune adresse de preuve ne mene a une page absente", async () => {
    const base = "https://test";
    const vues = new Set<string>();
    for (const referentiel of ["RGPD", "ISO27001:2022", "NIS2", "ANSSI-HG"])
      for (const format of [
        "ciso-assistant-v1",
        "raw",
        "oscal-v1",
        "splunk-cim-v1",
        "sentinel-cef-v1",
      ]) {
        const res = await GET(
          new Request(
            `${base}/api/v1/evidence-export?framework=${referentiel}&format=${format}`,
            { headers: { authorization: "Bearer hxa_x", host: "test" } },
          ),
        );
        expect(res.status, `${referentiel} ${format}`).toBe(200);
        const texte = await res.text();
        for (const m of texte.matchAll(/https:\/\/test(\/[^"\\\s|]*)/g))
          vues.add(m[1]);
      }
    expect([...vues]).toEqual(
      expect.arrayContaining(["/securite#rgpd", "/admin/conformite-rgpd"]),
    );
    for (const adresse of vues) {
      const [chemin, ancre] = adresse.split("#");
      expect(estServi(chemin), adresse).toBe(true);
      if (ancre) expect(ancreExiste(chemin, ancre), adresse).toBe(true);
    }
    expect([...vues].join(" ")).not.toMatch(/\/dpa\b|registre-traitements/);
  });

  it("la route, le lot CISO Assistant et la console disent la meme chose de chaque controle", async () => {
    // Trois copies de la regle vivaient dans trois fichiers. Elles lisent
    // maintenant lib/conformite/preuves.ts ; ce test dit si l'une s'en ecarte.
    for (const etat of [
      { cgv: null, contrat: null, registre: null },
      {
        cgv: { cgvVersion: "1.1", cgvAcceptedAt: new Date("2026-10-01") },
        contrat: null,
        registre: "en_cours",
      },
      {
        // Des CGV d'avant la 1.1, et un contrat signe a part.
        cgv: { cgvVersion: "1.0", cgvAcceptedAt: new Date("2026-08-17") },
        contrat: {
          dpaSignedAt: new Date("2026-08-17"),
          dpaReference: "DPA-2026-003",
        },
        registre: "fait",
      },
    ]) {
      traces.cgv = etat.cgv;
      traces.contrat = etat.contrat;
      traces.registre = etat.registre;
      const console = await computeAllFrameworksCoverage("t1");
      for (const ref of SUPPORTED_FRAMEWORKS) {
        const res = await GET(
          new Request(`https://test/api/v1/evidence-export?framework=${ref}`, {
            headers: { authorization: "Bearer hxa_x", host: "test" },
          }),
        );
        const route = (await res.json()) as { evidences: Preuve[] };
        const lot = await buildCisoBundle({
          tenant: { id: "t1", name: "Essai" },
          frameworkRef: ref,
          baseUrl: "https://test",
        });
        expect(lot.evidences, ref).toEqual(route.evidences);
        const ecran = console.find((c) => c.ref === ref)!;
        expect(
          ecran.controls.map((c) => [c.ref, c.status, c.scopeNote ?? null]),
          ref,
        ).toEqual(
          route.evidences.map((e) => [
            e.control_ref,
            e.status,
            e.scope_note ?? null,
          ]),
        );
      }
    }
  });
});
