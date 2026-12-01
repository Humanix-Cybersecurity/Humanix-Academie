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
  }),
}));

const journal = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      findUnique: async () => ({ id: "t1", name: "Essai", slug: "essai" }),
    },
    event: {
      create: (a: unknown) => {
        journal(a);
        return Promise.resolve({});
      },
    },
  },
}));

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
});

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
});
