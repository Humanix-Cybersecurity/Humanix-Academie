// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Calcul de la COUVERTURE de conformité multi-référentiels pour un tenant.
//
// Réutilise exactement la logique de /api/v1/evidence-export (mapping-grc +
// grc-metrics), généralisée aux 7 référentiels supportés, pour alimenter le
// hub /admin/conformite. La VÉRITÉ reste dans lib/mapping-grc.ts (principe :
// on ne surcote jamais un contrôle ; les contrôles hors périmètre Humanix
// sont déclarés `outOfScope` et affichés honnêtement).

import {
  AUCUNE_PIECE,
  chargerPieces,
  evaluerControle,
  noteDesPieces,
  type PiecesOrganisation,
} from "@/lib/conformite/preuves";
import {
  FRAMEWORKS,
  SUPPORTED_FRAMEWORKS,
  type FrameworkRef,
  type EvidenceStatus,
} from "@/lib/mapping-grc";
import { computeGrcMetrics } from "@/lib/grc-metrics";

export type ControlCoverage = {
  ref: string;
  name: string;
  category?: string;
  status: EvidenceStatus;
  /** Valeur métrique 0-1 (taux de complétion, score…), ou null si documentaire/non évalué. */
  score: number | null;
  scopeNote?: string;
};

export type FrameworkCoverage = {
  ref: FrameworkRef;
  title: string;
  publisher: string;
  url: string;
  controls: ControlCoverage[];
  outOfScope: { ref: string; reason: string }[];
  summary: {
    total: number;
    assessed: number;
    compliant: number;
    partial: number;
    nonCompliant: number;
    notAssessed: number;
    /** % de couverture pondéré : (compliant + 0,5·partial) / total. */
    coveragePct: number;
  };
};

function summarize(controls: ControlCoverage[]): FrameworkCoverage["summary"] {
  const total = controls.length;
  const compliant = controls.filter((c) => c.status === "compliant").length;
  const partial = controls.filter((c) => c.status === "partial").length;
  const nonCompliant = controls.filter(
    (c) => c.status === "non_compliant",
  ).length;
  const notAssessed = controls.filter(
    (c) => c.status === "not_assessed",
  ).length;
  const coveragePct =
    total === 0 ? 0 : Math.round(((compliant + 0.5 * partial) / total) * 100);
  return {
    total,
    assessed: total - notAssessed,
    compliant,
    partial,
    nonCompliant,
    notAssessed,
    coveragePct,
  };
}

/**
 * Couverture d'UN référentiel pour un tenant, à partir de métriques déjà
 * calculées et des traces que l'organisation a laissées de ses pièces
 * (contrat de sous-traitance, registre). Sans traces, les contrôles qui ne
 * reposent que sur elles ne sont pas évalués : cf. lib/conformite/preuves.ts.
 */
export function frameworkCoverage(
  ref: FrameworkRef,
  metrics: Awaited<ReturnType<typeof computeGrcMetrics>>,
  pieces: PiecesOrganisation = AUCUNE_PIECE,
): FrameworkCoverage {
  const fw = FRAMEWORKS[ref];
  const controls: ControlCoverage[] = fw.controls.map((control) => {
    const { status, score } = evaluerControle(control, metrics, pieces);
    // La note dit aussi d'où vient le statut : l'écran et l'export
    // racontent la même chose.
    const note = [control.scopeNote, noteDesPieces(control, pieces)]
      .filter(Boolean)
      .join(" ");
    return {
      ref: control.ref,
      name: control.name,
      category: control.category,
      status,
      score,
      scopeNote: note || undefined,
    };
  });

  return {
    ref,
    title: fw.title,
    publisher: fw.publisher,
    url: fw.url,
    controls,
    outOfScope: fw.outOfScope ?? [],
    summary: summarize(controls),
  };
}

/**
 * Couverture des 7 référentiels pour un tenant. Calcule les métriques GRC une
 * seule fois (coûteux) puis dérive chaque référentiel.
 */
export async function computeAllFrameworksCoverage(
  tenantId: string,
): Promise<FrameworkCoverage[]> {
  const [metrics, pieces] = await Promise.all([
    computeGrcMetrics(tenantId),
    chargerPieces(tenantId),
  ]);
  return SUPPORTED_FRAMEWORKS.map((ref) =>
    frameworkCoverage(ref, metrics, pieces),
  );
}
