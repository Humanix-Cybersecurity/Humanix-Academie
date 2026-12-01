// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Build du bundle d'evidence Humanix au format ciso-assistant-v1.
//
// Cette lib factorise la logique de construction du bundle utilisee :
//   1. Par l'endpoint REST GET /api/v1/evidence-export (consomme par le
//      connecteur Python externe ou autre outil GRC tiers).
//   2. Par la sync console admin (lib/ciso-assistant/sync.ts) qui pousse
//      les evidences vers une instance CISO Assistant configuree depuis
//      l'UI -- pas besoin de hit l'endpoint HTTP local.
//
// Le shape du bundle est identique pour les 2 chemins, donc une seule
// source de verite. Le routing API garde la responsabilite de l'auth,
// du rate limit, des formats alternatifs (OSCAL, Splunk, CEF) et du
// webhook outbound.

import {
  chargerPieces,
  construirePreuves,
  type Preuve,
} from "@/lib/conformite/preuves";
import { FRAMEWORKS, type FrameworkRef } from "@/lib/mapping-grc";
import { computeGrcMetrics } from "@/lib/grc-metrics";

/** Une preuve du lot : la meme que celle de la route d'export. */
export type CisoEvidence = Preuve;

export type CisoBundle = {
  version: "1.0";
  format: "ciso-assistant-v1";
  tenant: { id: string; name: string };
  framework: {
    ref: string;
    title: string;
    publisher: string;
    url: string;
  };
  generated_at: string;
  summary: {
    total_controls: number;
    assessed_controls: number;
    compliant: number;
    partial: number;
    non_compliant: number;
  };
  evidences: CisoEvidence[];
  out_of_scope: { ref: string; reason: string }[];
  meta: {
    tenant_id: string;
    api_key_id?: string;
    humanix_version: string;
    docs: string;
  };
};

export async function buildCisoBundle(opts: {
  tenant: { id: string; name: string };
  frameworkRef: FrameworkRef;
  baseUrl: string;
  apiKeyId?: string;
  controlsFilter?: Set<string>;
}): Promise<CisoBundle> {
  const { tenant, frameworkRef, baseUrl, apiKeyId, controlsFilter } = opts;
  const framework = FRAMEWORKS[frameworkRef];
  const [metrics, pieces] = await Promise.all([
    computeGrcMetrics(tenant.id),
    chargerPieces(tenant.id),
  ]);

  const evidences: CisoEvidence[] = construirePreuves({
    framework,
    metrics,
    pieces,
    baseUrl,
    tenantId: tenant.id,
    controlsFilter,
  });

  return {
    version: "1.0",
    format: "ciso-assistant-v1",
    tenant: { id: tenant.id, name: tenant.name },
    framework: {
      ref: framework.ref,
      title: framework.title,
      publisher: framework.publisher,
      url: framework.url,
    },
    generated_at: new Date().toISOString(),
    summary: {
      total_controls: framework.controls.length,
      assessed_controls: evidences.filter((e) => e.status !== "not_assessed")
        .length,
      compliant: evidences.filter((e) => e.status === "compliant").length,
      partial: evidences.filter((e) => e.status === "partial").length,
      non_compliant: evidences.filter((e) => e.status === "non_compliant")
        .length,
    },
    evidences,
    out_of_scope: framework.outOfScope,
    meta: {
      tenant_id: tenant.id,
      ...(apiKeyId && { api_key_id: apiKeyId }),
      humanix_version: "v1.0",
      docs: `${baseUrl}/integrations/ciso-assistant`,
    },
  };
}
