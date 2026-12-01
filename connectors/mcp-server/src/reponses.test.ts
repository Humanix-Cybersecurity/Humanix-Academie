// Ce que le produit repond, l'agent doit pouvoir le lire.
//
// Ces tests passent par le vrai client HTTP, contre un serveur local dont on
// regle la reponse. Deux defauts sont partis d'ici sans etre vus, parce que
// tools.test.ts remplace api.ts par des doublures :
//   - les formats splunk-cim-v1 et sentinel-cef-v1 de la route d'export sont
//     du texte, et le client les lisait en JSON ;
//   - une erreur du produit arrivait a l'agent reduite a son code, sans le
//     motif que la route ecrit dans le corps.

import { createServer, type IncomingMessage, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { HumanixConfig } from "./api.js";
import { callTool } from "./tools.js";

type Reponse = { status: number; type: string; corps: string };

let serveur: Server;
let cfg: HumanixConfig;
let reponse: Reponse;
let derniere: IncomingMessage | undefined;

function repondre(status: number, type: string, corps: string): void {
  reponse = { status, type, corps };
}

beforeAll(async () => {
  serveur = createServer((req, res) => {
    derniere = req;
    res.writeHead(reponse.status, { "content-type": reponse.type });
    res.end(reponse.corps);
  });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  const adresse = serveur.address();
  if (adresse === null || typeof adresse === "string") {
    throw new Error("serveur local sans port");
  }
  cfg = { baseUrl: `http://127.0.0.1:${adresse.port}`, apiKey: "hxa_essai" };
});

afterAll(async () => {
  await new Promise<void>((ok) => serveur.close(() => ok()));
});

beforeEach(() => {
  derniere = undefined;
  repondre(200, "application/json", "{}");
});

describe("reponses servies", () => {
  it("rend le JSON de la route", async () => {
    repondre(200, "application/json", '{"data":{"conformityScore":62}}');
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r).toEqual({ ok: true, data: { data: { conformityScore: 62 } } });
  });

  it("lit le JSON d'OSCAL, servi sous application/oscal+json", async () => {
    repondre(
      200,
      "application/oscal+json; charset=utf-8",
      '{"assessment-results":{"uuid":"u"}}',
    );
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", format: "oscal-v1" },
      cfg,
    );
    expect(r).toEqual({
      ok: true,
      data: { "assessment-results": { uuid: "u" } },
    });
  });

  it("rend le NDJSON de splunk-cim-v1 tel quel", async () => {
    const ndjson = '{"event":{"control":"a"}}\n{"event":{"control":"b"}}\n';
    repondre(200, "application/x-ndjson; charset=utf-8", ndjson);
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", format: "splunk-cim-v1" },
      cfg,
    );
    expect(r).toEqual({ ok: true, data: ndjson });
  });

  it("rend les lignes CEF de sentinel-cef-v1 telles quelles", async () => {
    const cef = "CEF:0|Humanix|Academy|1.0|humanix.nis2.a|Evidence|1|rt=1\n";
    repondre(200, "text/plain; charset=utf-8", cef);
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", format: "sentinel-cef-v1" },
      cfg,
    );
    expect(r).toEqual({ ok: true, data: cef });
  });

  it("envoie la cle dans l'en-tete, jamais dans l'adresse", async () => {
    await callTool("humanix_compliance_score", {}, cfg);
    expect(derniere?.headers.authorization).toBe("Bearer hxa_essai");
    expect(derniere?.url).toBe("/api/v1/conformity-score");
  });
});

describe("reponses qui ne sont pas la donnee demandee", () => {
  it("refuse une page HTML la ou la route rend du JSON", async () => {
    repondre(200, "text/html", "<html>portail</html>");
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r).toMatchObject({ ok: false, error: "Reponse non-JSON" });
  });

  it("refuse une page HTML la ou la route rend du texte", async () => {
    // Un format texte ne se reconnait pas a son contenu : sans controle du
    // type, la page d'un proxy passerait pour l'export demande.
    repondre(200, "text/html; charset=utf-8", "<html>portail</html>");
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", format: "sentinel-cef-v1" },
      cfg,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("Reponse inattendue");
      expect(r.error).toContain("text/html");
    }
  });

  it("ne suit pas une redirection", async () => {
    repondre(302, "text/html", "");
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r.ok).toBe(false);
  });
});

describe("erreurs du produit", () => {
  it("rend le motif et le message ecrits par la route", async () => {
    repondre(
      404,
      "application/json",
      '{"error":"team_not_found","message":"Aucun groupe avec slug \\"compta\\" sur ce tenant."}',
    );
    const r = await callTool(
      "humanix_team_module_performance",
      { module: "mots-de-passe", team: "compta" },
      cfg,
    );
    expect(r).toEqual({
      ok: false,
      code: 404,
      error: 'team_not_found - Aucun groupe avec slug "compta" sur ce tenant.',
    });
  });

  it("rend le motif seul quand la route n'ecrit pas de message", async () => {
    repondre(402, "application/json", '{"error":"plan_upgrade_required"}');
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r).toEqual({
      ok: false,
      code: 402,
      error: "plan_upgrade_required",
    });
  });

  it("s'en tient au statut quand le corps n'est pas du JSON", async () => {
    repondre(502, "text/html", "<html>Bad Gateway</html>");
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r).toEqual({ ok: false, code: 502, error: "Humanix API 502" });
  });

  it("s'en tient au statut quand le JSON n'a ni motif ni message", async () => {
    repondre(500, "application/json", '{"error":{"code":1},"message":42}');
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r).toEqual({ ok: false, code: 500, error: "Humanix API 500" });
  });

  it("borne la longueur de ce qui est rendu a l'agent", async () => {
    repondre(
      400,
      "application/json",
      JSON.stringify({ error: "x", message: "m".repeat(5000) }),
    );
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBe(300);
  });
});
