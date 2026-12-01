// Definitions des outils MCP exposes par humanix-mcp-server.
//
// Schema JSON-RPC compatible MCP : chaque tool a un nom canonique,
// une description riche pour le LLM, et un schema JSON Schema strict
// pour valider les arguments. La structure est volontairement decouplee
// de l'API REST Humanix pour pouvoir ajouter des transformations,
// du filtrage et de l'audit avant de retourner les donnees a l'agent.

import {
  fetchConformityScore,
  fetchEvidenceExport,
  fetchModuleRecommendations,
  fetchTeamModulePerformance,
  HumanixApiError,
  type EvidenceFormat,
  type EvidenceFramework,
  type HumanixConfig,
} from "./api.js";

const FRAMEWORK_VALUES = [
  "ISO27001:2022",
  "NIS2",
  "RGPD",
  "ANSSI-HG",
  "NIST-CSF",
] as const satisfies ReadonlyArray<EvidenceFramework>;

const FORMAT_VALUES = [
  "ciso-assistant-v1",
  "oscal-v1",
  "splunk-cim-v1",
  "sentinel-cef-v1",
] as const satisfies ReadonlyArray<EvidenceFormat>;

// Format demande quand l'agent n'en donne pas : celui que la route applique
// elle-meme par defaut.
const DEFAULT_FORMAT: EvidenceFormat = "ciso-assistant-v1";

// Mots-cles de lib/threat-modules.ts (THREAT_TO_MODULES), la table que lit
// /api/v1/recommend-modules. Elle ne connait pas le francais courant :
// « fraude au president » ne rend rien, et « mot de passe » rend les modules
// de teletravail, parce que « mot » se lit dans « remote_work ». L'outil
// annoncait du texte libre « en anglais ou francais » ; on donne plutot a
// l'agent le vocabulaire qui marche. src/routes.test.ts verifie que chaque
// mot liste ici est bien une cle de la table.
const THREAT_KEYWORDS = [
  "phishing",
  "spear_phishing",
  "whaling",
  "vishing",
  "smishing",
  "quishing",
  "ransomware",
  "malware",
  "data_breach",
  "password",
  "credential_stuffing",
  "social_engineering",
  "insider_threat",
  "cloud",
  "remote_work",
  "byod",
  "shadow_it",
  "rgpd",
  "nis2",
  "supply_chain",
  "ai_misuse",
  "visio",
  "meeting",
  "social_media",
  "physical_access",
  "incident_response",
  "hr",
  "accounting",
  "dev",
  "crypto",
  "sextortion",
] as const;

export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
};

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: "humanix_evidence_export",
    description:
      "Exporte, pour un référentiel de conformité, l'état de chaque contrôle que Humanix sait prouver (statut, score, preuves associées) et un résumé : contrôles conformes, partiels, non conformes. Utile pour un audit ou pour alimenter CISO Assistant. Lecture seule : rien n'est modifié, mais chaque export est journalisé, notifié aux webhooks abonnés, et la route est limitée à 10 appels par heure et par organisation.",
    inputSchema: {
      type: "object",
      properties: {
        framework: {
          type: "string",
          enum: FRAMEWORK_VALUES as unknown as string[],
          description: "Framework de conformite cible.",
        },
        format: {
          type: "string",
          enum: FORMAT_VALUES as unknown as string[],
          description:
            "Format de sortie. ciso-assistant-v1 (défaut) = JSON, résumé et état de chaque contrôle. oscal-v1 = NIST OSCAL Assessment Results, en JSON. splunk-cim-v1 = événements Splunk CIM, rendus en texte (NDJSON, une ligne par contrôle). sentinel-cef-v1 = lignes ArcSight CEF (Sentinel, QRadar, Sekoia), rendues en texte.",
          default: DEFAULT_FORMAT,
        },
      },
      required: ["framework"],
      additionalProperties: false,
    },
  },
  {
    name: "humanix_compliance_score",
    description:
      "Score global de conformité cyber humaine de l'organisation, de 0 à 100, avec le taux d'activation des comptes, les épisodes terminés sur les épisodes attendus et un verdict. Le score est global : il ne dépend d'aucun référentiel et ne détaille aucun contrôle. Pour l'état d'un référentiel contrôle par contrôle, utiliser humanix_evidence_export. Lecture seule.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "humanix_team_module_performance",
    description:
      "Repond a une question RSSI type 'Qui dans mon equipe Marketing n'a pas compris la politique de mots de passe ?'. Retourne les metriques agregees (taux completion, score quiz moyen, count failing users) + top 5 users en echec PSEUDONYMISES (hash + service) pour un module Humanix donne, optionnellement filtre sur une equipe (Group). Read-only et RGPD-safe.",
    inputSchema: {
      type: "object",
      properties: {
        module: {
          type: "string",
          description:
            "Slug technique du module Humanix (ex: 'mots-de-passe', 'phishing', 'ransomware').",
        },
        team: {
          type: "string",
          description:
            "Optionnel : slug d'une equipe (Group) du tenant pour scoper la mesure (ex: 'compta', 'rh', 'marketing'). Si absent, mesure sur tous les utilisateurs LEARNER actifs du tenant.",
        },
      },
      required: ["module"],
      additionalProperties: false,
    },
  },
  {
    name: "humanix_recommend_modules_for_threat",
    description: `Recommande les modules Humanix à prescrire face à une menace, triés par pertinence : 5 par défaut, 20 au plus, aucun si rien ne correspond. La route reconnaît des mots-clés, pas des phrases : ${THREAT_KEYWORDS.join(", ")}. Traduire la menace dans ces termes avant d'appeler : « fraude au président » devient whaling, « mot de passe » devient password. Utile pour passer d'une analyse de risque à un parcours de formation ciblé. Lecture seule.`,
    inputSchema: {
      type: "object",
      properties: {
        threat: {
          type: "string",
          description:
            "Un ou plusieurs mots-clés parmi ceux que la route reconnaît (ex. : 'phishing', 'whaling', 'password', 'ransomware', 'nis2'). Une phrase en français courant ne correspond à rien.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 5,
          description: "Nombre maximum de recommandations a retourner.",
        },
      },
      required: ["threat"],
      additionalProperties: false,
    },
  },
] as const;

export type ToolCallResult =
  { ok: true; data: unknown } | { ok: false; error: string; code?: number };

// Validateurs runtime - on ne fait pas confiance au LLM pour respecter le
// JSON Schema. On rejette toute valeur hors enum / hors range avec un
// message clair que l'agent IA peut interpreter et corriger.
export async function callTool(
  name: string,
  args: Record<string, unknown>,
  cfg: HumanixConfig,
): Promise<ToolCallResult> {
  // Un argument que l'outil ne declare pas est refuse, pas ignore. Le schema
  // l'interdit deja (additionalProperties: false), mais rien ne l'appliquait :
  // humanix_compliance_score(framework="NIS2") aurait rendu le score global
  // comme si c'etait celui de NIS2.
  const outil = TOOLS.find((t) => t.name === name);
  if (outil) {
    const acceptes = Object.keys(outil.inputSchema.properties);
    const inconnus = Object.keys(args).filter((k) => !acceptes.includes(k));
    if (inconnus.length > 0) {
      return {
        ok: false,
        error: `Argument inconnu pour ${name} : ${inconnus.join(", ")}. Arguments acceptés : ${acceptes.length > 0 ? acceptes.join(", ") : "aucun"}.`,
      };
    }
  }

  try {
    switch (name) {
      case "humanix_evidence_export": {
        const framework = parseFramework(args.framework);
        const format = parseFormat(args.format ?? DEFAULT_FORMAT);
        const data = await fetchEvidenceExport(cfg, framework, format);
        return { ok: true, data };
      }
      case "humanix_compliance_score": {
        const data = await fetchConformityScore(cfg);
        return { ok: true, data };
      }
      case "humanix_team_module_performance": {
        const moduleSlug = parseSlug(args.module, "module");
        const teamSlug =
          args.team !== undefined ? parseSlug(args.team, "team") : undefined;
        const data = await fetchTeamModulePerformance(
          cfg,
          moduleSlug,
          teamSlug,
        );
        return { ok: true, data };
      }
      case "humanix_recommend_modules_for_threat": {
        const threat = parseFreeText(args.threat, "threat");
        const limit = parseLimit(args.limit ?? 5, 1, 20);
        const data = await fetchModuleRecommendations(cfg, threat, limit);
        return { ok: true, data };
      }
      default:
        return { ok: false, error: `Outil inconnu: ${name}` };
    }
  } catch (err) {
    if (err instanceof HumanixApiError) {
      return {
        ok: false,
        error: err.message,
        code: err.status,
      };
    }
    if (err instanceof Error) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Erreur inconnue" };
  }
}

/**
 * Texte rendu a l'agent. Le JSON est mis en forme ; ce qui est deja du texte
 * (NDJSON, CEF) passe tel quel, sans guillemets ni retours a la ligne
 * echappes.
 */
export function toText(data: unknown): string {
  return typeof data === "string" ? data : JSON.stringify(data, null, 2);
}

function parseFramework(v: unknown): EvidenceFramework {
  if (
    typeof v !== "string" ||
    !FRAMEWORK_VALUES.includes(v as EvidenceFramework)
  ) {
    throw new Error(
      `framework invalide. Attendu: ${FRAMEWORK_VALUES.join(", ")}. Recu: ${String(v)}`,
    );
  }
  return v as EvidenceFramework;
}

function parseFormat(v: unknown): EvidenceFormat {
  if (typeof v !== "string" || !FORMAT_VALUES.includes(v as EvidenceFormat)) {
    throw new Error(
      `format invalide. Attendu: ${FORMAT_VALUES.join(", ")}. Recu: ${String(v)}`,
    );
  }
  return v as EvidenceFormat;
}

function parseLimit(v: unknown, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(
      `Valeur invalide. Attendu entier entre ${min} et ${max}. Recu: ${String(v)}`,
    );
  }
  return n;
}

function parseSlug(v: unknown, paramName: string): string {
  if (typeof v !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(v)) {
    throw new Error(
      `${paramName} invalide. Attendu slug en minuscules (a-z 0-9 -), 64 chars max. Recu: ${String(v)}`,
    );
  }
  return v;
}

function parseFreeText(v: unknown, paramName: string): string {
  if (typeof v !== "string" || v.trim().length === 0 || v.length > 500) {
    throw new Error(
      `${paramName} invalide. Attendu texte 1-500 chars. Recu: ${String(v)}`,
    );
  }
  return v.trim();
}
