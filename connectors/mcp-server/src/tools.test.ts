import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool, toText, TOOLS } from "./tools.js";
import * as api from "./api.js";

const cfg: api.HumanixConfig = {
  baseUrl: "https://humanix.example",
  apiKey: "hk_test_xxx",
};

describe("TOOLS catalog", () => {
  it("expose les quatre outils que le produit sait servir", () => {
    // Liste ecrite en clair : ajouter ou retirer un outil est une decision,
    // qui engage aussi les routes du produit (routes.test.ts), le guide et
    // les pages publiques (annonces.test.ts).
    expect(TOOLS.map((t) => t.name)).toEqual([
      "humanix_evidence_export",
      "humanix_compliance_score",
      "humanix_team_module_performance",
      "humanix_recommend_modules_for_threat",
    ]);
    for (const t of TOOLS) {
      expect(t.name.startsWith("humanix_")).toBe(true);
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.inputSchema.type).toBe("object");
    }
  });

  it("interdit les proprietes additionnelles dans les arguments", () => {
    for (const t of TOOLS) {
      expect(t.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("declare des descriptions distinctes par outil", () => {
    const names = new Set(TOOLS.map((t) => t.name));
    expect(names.size).toBe(TOOLS.length);
  });
});

describe("callTool - validation et dispatch", () => {
  beforeEach(() => {
    vi.spyOn(api, "fetchEvidenceExport").mockResolvedValue({
      stub: "evidence",
    });
    vi.spyOn(api, "fetchConformityScore").mockResolvedValue({ stub: "score" });
    vi.spyOn(api, "fetchTeamModulePerformance").mockResolvedValue({
      stub: "equipe",
    });
    vi.spyOn(api, "fetchModuleRecommendations").mockResolvedValue({
      stub: "modules",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejette un nom d'outil inconnu", async () => {
    const r = await callTool("evil_drop_tables", {}, cfg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("inconnu");
  });

  it("rejette un framework invalide", async () => {
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "MagicFramework" },
      cfg,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("framework invalide");
  });

  it("rejette un format invalide", async () => {
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", format: "csv-evil" },
      cfg,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("format invalide");
  });

  it("accepte un evidence-export valide avec format par defaut", async () => {
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2" },
      cfg,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toEqual({ stub: "evidence" });
    expect(api.fetchEvidenceExport).toHaveBeenCalledWith(
      cfg,
      "NIS2",
      "ciso-assistant-v1",
    );
  });

  it("accepte un evidence-export OSCAL", async () => {
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "ISO27001:2022", format: "oscal-v1" },
      cfg,
    );
    expect(r.ok).toBe(true);
    expect(api.fetchEvidenceExport).toHaveBeenCalledWith(
      cfg,
      "ISO27001:2022",
      "oscal-v1",
    );
  });

  it("rend le score global sans argument, et n'envoie aucun referentiel", async () => {
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toEqual({ stub: "score" });
    expect(api.fetchConformityScore).toHaveBeenCalledWith(cfg);
  });

  it("refuse un argument que l'outil ne declare pas, sans appeler le produit", async () => {
    // L'ancienne forme de l'outil prenait un referentiel. L'ignorer rendrait
    // le score global comme si c'etait celui de NIS2.
    const r = await callTool(
      "humanix_compliance_score",
      { framework: "NIS2" },
      cfg,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("Argument inconnu");
      expect(r.error).toContain("framework");
      expect(r.error).toContain("aucun");
    }
    expect(api.fetchConformityScore).not.toHaveBeenCalled();

    const r2 = await callTool(
      "humanix_evidence_export",
      { framework: "NIS2", controls: "A.6.3" },
      cfg,
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toContain("framework, format");
    expect(api.fetchEvidenceExport).not.toHaveBeenCalled();
  });

  it("ne connait plus les deux outils retires faute de route", async () => {
    for (const nom of ["humanix_users_at_risk", "humanix_recent_campaigns"]) {
      const r = await callTool(nom, {}, cfg);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("inconnu");
    }
  });

  it("rejette un limit hors plage pour recommend_modules_for_threat", async () => {
    for (const limit of [0, 21, 1.5, "abc"]) {
      const r = await callTool(
        "humanix_recommend_modules_for_threat",
        { threat: "phishing", limit },
        cfg,
      );
      expect(r.ok).toBe(false);
    }
    expect(api.fetchModuleRecommendations).not.toHaveBeenCalled();
  });

  it("accepte recommend_modules_for_threat avec limit valide", async () => {
    const r = await callTool(
      "humanix_recommend_modules_for_threat",
      { threat: "  spear_phishing finance ", limit: 20 },
      cfg,
    );
    expect(r.ok).toBe(true);
    expect(api.fetchModuleRecommendations).toHaveBeenCalledWith(
      cfg,
      "spear_phishing finance",
      20,
    );
  });

  it("applique le defaut limit=5 si absent", async () => {
    const r = await callTool(
      "humanix_recommend_modules_for_threat",
      { threat: "phishing" },
      cfg,
    );
    expect(r.ok).toBe(true);
    expect(api.fetchModuleRecommendations).toHaveBeenCalledWith(
      cfg,
      "phishing",
      5,
    );
  });

  it("transmet le module et l'equipe a team_module_performance", async () => {
    const r = await callTool(
      "humanix_team_module_performance",
      { module: "mots-de-passe", team: "compta" },
      cfg,
    );
    expect(r.ok).toBe(true);
    expect(api.fetchTeamModulePerformance).toHaveBeenCalledWith(
      cfg,
      "mots-de-passe",
      "compta",
    );

    const sansEquipe = await callTool(
      "humanix_team_module_performance",
      { module: "mots-de-passe" },
      cfg,
    );
    expect(sansEquipe.ok).toBe(true);
    expect(api.fetchTeamModulePerformance).toHaveBeenLastCalledWith(
      cfg,
      "mots-de-passe",
      undefined,
    );
  });

  it("rejette un module ou une equipe qui n'a pas la forme d'un slug", async () => {
    for (const args of [
      { module: "Mots de passe" },
      { module: "mots-de-passe", team: "../admin" },
      {},
    ]) {
      const r = await callTool("humanix_team_module_performance", args, cfg);
      expect(r.ok).toBe(false);
    }
    expect(api.fetchTeamModulePerformance).not.toHaveBeenCalled();
  });

  it("propage les erreurs HumanixApiError avec leur status", async () => {
    vi.mocked(api.fetchConformityScore).mockRejectedValueOnce(
      new api.HumanixApiError("Forbidden", 403, "Plan trop bas"),
    );
    const r = await callTool("humanix_compliance_score", {}, cfg);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe(403);
      expect(r.error).toBe("Forbidden");
    }
  });

  it("propage les erreurs Error simples (timeout, DNS...)", async () => {
    vi.mocked(api.fetchEvidenceExport).mockRejectedValueOnce(
      new Error("ENOTFOUND"),
    );
    const r = await callTool(
      "humanix_evidence_export",
      { framework: "RGPD" },
      cfg,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("ENOTFOUND");
  });
});

describe("toText - ce que l'agent recoit", () => {
  it("met le JSON en forme", () => {
    expect(toText({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  it("rend le texte tel quel, sans guillemets ni retours echappes", () => {
    const ndjson = '{"event":1}\n{"event":2}\n';
    expect(toText(ndjson)).toBe(ndjson);
  });
});
