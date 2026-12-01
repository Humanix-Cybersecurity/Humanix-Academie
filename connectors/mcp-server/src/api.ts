// Client HTTP minimal pour l'API REST Humanix Academie.
//
// Cible : un RSSI qui interroge ses donnees Humanix en langage naturel
// via un agent IA conforme MCP -- Mistral en first (souverain FR), puis
// LM Studio / Anything LLM / Ollama en local, et ChatGPT/Claude/Gemini
// en option. On reste read-only par design : le MCP server n'a pas
// vocation a modifier l'etat (les agents IA n'ont pas l'autorite humaine
// pour cela). Les ecritures restent dans /admin.

import { request } from "node:https";
import { request as httpRequest } from "node:http";
import { URL } from "node:url";

export type HumanixConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
};

export class HumanixApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly body?: string,
  ) {
    super(message);
    this.name = "HumanixApiError";
  }
}

// Endpoints exposes par le MCP server. Tous read-only.
//
// REGLE : chaque chemin ecrit ici est une route de app/api/v1, et chaque
// parametre envoye est lu par cette route. src/routes.test.ts le verifie en
// lisant les fichiers du produit. Trois fonctions appelaient des routes qui
// n'ont jamais existe (compliance-score, summary, campaigns/recent) : leurs
// outils ne pouvaient rendre que 404, et rien ne le signalait.
export type EvidenceFramework =
  "ISO27001:2022" | "NIS2" | "RGPD" | "ANSSI-HG" | "NIST-CSF";

// Formats de la route d'export (SUPPORTED_FORMATS dans
// app/api/v1/evidence-export/route.ts). "ciso-assistant-v1" est son format
// par defaut. L'ancien defaut d'ici, "humanix-v1", n'en a jamais fait
// partie : la route repondait 400.
export type EvidenceFormat =
  "ciso-assistant-v1" | "oscal-v1" | "splunk-cim-v1" | "sentinel-cef-v1";

// Ces deux formats ne sont pas du JSON : la route rend du NDJSON (une ligne
// par evenement) et des lignes CEF. Les lire en JSON echouait a tout coup.
const FORMATS_TEXTE: Partial<Record<EvidenceFormat, string>> = {
  "splunk-cim-v1": "application/x-ndjson",
  "sentinel-cef-v1": "text/plain",
};

export async function fetchEvidenceExport(
  cfg: HumanixConfig,
  framework: EvidenceFramework,
  format: EvidenceFormat = "ciso-assistant-v1",
): Promise<unknown> {
  const chemin = `/api/v1/evidence-export?framework=${encodeURIComponent(framework)}&format=${encodeURIComponent(format)}`;
  const typeTexte = FORMATS_TEXTE[format];
  return typeTexte ? getText(cfg, chemin, typeTexte) : getJson(cfg, chemin);
}

// Score global de l'organisation. La route ne lit aucun parametre : elle ne
// connait pas de referentiel, et lui en envoyer un serait ignore en silence.
export async function fetchConformityScore(
  cfg: HumanixConfig,
): Promise<unknown> {
  return getJson(cfg, "/api/v1/conformity-score");
}

// v0.2 - Drill-down par equipe / module pour les agents IA
export async function fetchTeamModulePerformance(
  cfg: HumanixConfig,
  moduleSlug: string,
  teamSlug?: string,
): Promise<unknown> {
  const params = new URLSearchParams({ module: moduleSlug });
  if (teamSlug) params.set("team", teamSlug);
  return getJson(cfg, `/api/v1/team-module-performance?${params.toString()}`);
}

// v0.2 - Recommandation de modules pour traiter une menace
export async function fetchModuleRecommendations(
  cfg: HumanixConfig,
  threatQuery: string,
  limit = 5,
): Promise<unknown> {
  const params = new URLSearchParams({
    threat: threatQuery,
    limit: String(limit),
  });
  return getJson(cfg, `/api/v1/recommend-modules?${params.toString()}`);
}

type Reponse = { status: number; type: string; corps: string };

async function getJson(cfg: HumanixConfig, path: string): Promise<unknown> {
  const r = await get(cfg, path, "application/json");
  try {
    return JSON.parse(r.corps);
  } catch {
    throw new HumanixApiError(
      "Reponse non-JSON",
      r.status,
      r.corps.slice(0, 500),
    );
  }
}

// Pour les formats qui ne sont pas du JSON. On exige le type annonce par la
// route : sans cela, la page HTML d'un proxy ou d'une mauvaise adresse serait
// rendue a l'agent comme si c'etait la donnee demandee.
async function getText(
  cfg: HumanixConfig,
  path: string,
  typeAttendu: string,
): Promise<string> {
  const r = await get(cfg, path, typeAttendu);
  if (!r.type.toLowerCase().startsWith(typeAttendu)) {
    throw new HumanixApiError(
      `Reponse inattendue : ${r.type || "sans type"} au lieu de ${typeAttendu}`,
      r.status,
      r.corps.slice(0, 500),
    );
  }
  return r.corps;
}

// Le produit accompagne ses erreurs d'un corps {"error": "...", "message":
// "..."} : team_not_found, unsupported_format, plan_upgrade_required... C'est
// ce texte qui dit a l'agent quoi corriger. Sans lui, « 404 » ne distingue pas
// une equipe inconnue d'une route qui n'existe pas.
function messageErreur(status: number | undefined, corps: string): string {
  try {
    const json: unknown = JSON.parse(corps);
    if (json !== null && typeof json === "object") {
      const { error, message } = json as Record<string, unknown>;
      const detail = [error, message]
        .filter((v): v is string => typeof v === "string" && v.length > 0)
        .join(" - ");
      if (detail) return detail.slice(0, 300);
    }
  } catch {
    // Corps absent ou non JSON (page d'un proxy) : le statut seul.
  }
  return `Humanix API ${status}`;
}

// Implementation HTTP commune. On evite fetch() pour rester compatible Node 20
// sans flags experimentaux et pour avoir un controle fin sur le timeout.
// Une redirection n'est pas suivie : la cle ne part que vers l'adresse ecrite.
function get(
  cfg: HumanixConfig,
  path: string,
  accept: string,
): Promise<Reponse> {
  const url = new URL(path, cfg.baseUrl);
  const isHttps = url.protocol === "https:";
  const requestFn = isHttps ? request : httpRequest;
  const timeoutMs = cfg.timeoutMs ?? 10_000;

  return new Promise((resolve, reject) => {
    const req = requestFn(
      {
        method: "GET",
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "User-Agent": "humanix-mcp-server/0.1.0",
          Accept: accept,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf-8");
          if (!res.statusCode || res.statusCode >= 400) {
            reject(
              new HumanixApiError(
                messageErreur(res.statusCode, body),
                res.statusCode,
                body,
              ),
            );
            return;
          }
          resolve({
            status: res.statusCode,
            type: String(res.headers["content-type"] ?? ""),
            corps: body,
          });
        });
      },
    );
    req.on("error", (err) => reject(new HumanixApiError(err.message)));
    req.on("timeout", () => {
      req.destroy();
      reject(new HumanixApiError(`Timeout apres ${timeoutMs}ms`));
    });
    req.end();
  });
}

export function loadConfigFromEnv(): HumanixConfig {
  const apiKey = process.env.HUMANIX_API_KEY;
  const baseUrl = process.env.HUMANIX_BASE_URL;

  if (!apiKey) {
    throw new Error(
      "HUMANIX_API_KEY non defini. Cf. README et /admin/api-keys pour generer une cle.",
    );
  }
  // Pas de valeur par defaut : la cle d'API part en en-tete vers cette URL,
  // elle ne doit donc aller qu'a l'adresse que la personne a ecrite
  // elle-meme. L'ancien defaut (app.humanix-cybersecurity.fr) ne designait
  // aucun serveur.
  if (!baseUrl) {
    throw new Error(
      "HUMANIX_BASE_URL non defini. Indiquez l'URL de votre instance Humanix, celle ou vous vous connectez (cf. README).",
    );
  }
  if (!/^https?:\/\//.test(baseUrl)) {
    throw new Error(
      `HUMANIX_BASE_URL doit commencer par http(s):// (recu: ${baseUrl})`,
    );
  }
  return { apiKey, baseUrl };
}
