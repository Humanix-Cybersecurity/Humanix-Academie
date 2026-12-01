// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Statut d'un controle et preuves qui le fondent.
//
// UNE SEULE REGLE, POUR TROIS LECTEURS
//
//   La route /api/v1/evidence-export, le lot pousse vers CISO Assistant et la
//   console /admin/conformite recopiaient chacun la meme decision. Elle est
//   ici, une fois (lib/conformite/preuves.test.ts refuse une quatrieme copie).
//
// CE QU'UNE PREUVE DOCUMENTAIRE PROUVE
//
//   Un controle dont tous les artefacts sont des documents etait « conforme
//   par construction » : on tenait pour acquis que le document existait. C'est
//   vrai de ce que Humanix produit lui-meme pour chaque organisation (journal
//   d'audit, pack NIS2, procedure d'incident, certificats, rapport). Ce ne
//   l'est pas de deux pieces que Humanix ne produit pas :
//
//   - le CONTRAT DE SOUS-TRAITANCE (DPA). Les CGV disent qu'il est accepte
//     avec elles a la commande en ligne, et signe a part pour les contrats
//     Enterprise et les revendeurs. La seule trace que le produit en a est
//     donc la date d'acceptation des CGV (Tenant.cgvAcceptedAt) ;
//   - le REGISTRE DES TRAITEMENTS. Il est tenu par l'organisation, hors de
//     Humanix, qui n'en fournit qu'un modele. La seule trace est l'etape
//     « registre » de son parcours RGPD (/admin/conformite-rgpd), qu'elle
//     declare a faire, en cours ou faite.
//
//   Jusqu'en decembre 2026 ces deux pieces renvoyaient vers /dpa et
//   /registre-traitements, deux pages qui n'ont jamais existe, et les
//   controles qui n'avaient qu'elles etaient declares conformes chez tout le
//   monde. Regle du fichier lib/mapping-grc.ts : on ne surcote jamais un
//   controle ; sans la donnee, il est « non evalue ».

import { STATUTS, type StatutEtape } from "@/lib/conformite-rgpd/catalogue";
import { dateParis } from "@/lib/date-paris";
import { db } from "@/lib/db";
import {
  resolveArtifactUrl,
  resolveMetricValue,
  type GrcMetrics,
} from "@/lib/grc-metrics";
import {
  isDocumentaryOnly,
  statusFromMetric,
  type ArtifactSource,
  type ControlMapping,
  type EvidenceStatus,
  type FrameworkMapping,
} from "@/lib/mapping-grc";

/** L'etape du parcours RGPD qui porte le registre (lib/conformite-rgpd). */
const CLE_REGISTRE = "registre-traitements";

/** Les traces qu'une organisation a laissees des pieces qu'elle detient. */
export type PiecesOrganisation = {
  /** Acceptation en ligne des CGV, qui emportent le contrat de sous-traitance. */
  cgvAccepteesLe: Date | null;
  cgvVersion: string | null;
  /** Etat declare de l'etape « registre » du parcours RGPD. */
  registre: StatutEtape | null;
};

export const AUCUNE_PIECE: PiecesOrganisation = {
  cgvAccepteesLe: null,
  cgvVersion: null,
  registre: null,
};

export async function chargerPieces(
  tenantId: string,
): Promise<PiecesOrganisation> {
  const [tenant, etape] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: { cgvVersion: true, cgvAcceptedAt: true },
    }),
    db.etapeConformiteTenant.findUnique({
      where: { tenantId_cle: { tenantId, cle: CLE_REGISTRE } },
      select: { statut: true },
    }),
  ]);
  const statut = etape?.statut;
  return {
    cgvAccepteesLe: tenant?.cgvAcceptedAt ?? null,
    cgvVersion: tenant?.cgvVersion ?? null,
    // Un statut que le catalogue ne connait pas ne vaut pas preuve.
    registre: (STATUTS as readonly string[]).includes(statut ?? "")
      ? (statut as StatutEtape)
      : null,
  };
}

/** Ce qu'une piece documentaire permet de dire pour CETTE organisation. */
export function statutDeLaPiece(
  artefact: ArtifactSource,
  pieces: PiecesOrganisation,
): EvidenceStatus {
  switch (artefact.source) {
    case "dpa_pdf":
      return pieces.cgvAccepteesLe ? "compliant" : "not_assessed";
    case "registre_traitements_pdf":
      if (pieces.registre === "fait") return "compliant";
      if (pieces.registre === "en_cours") return "partial";
      return "not_assessed";
    default:
      // Produit par Humanix pour chaque organisation : existe par construction.
      return "compliant";
  }
}

/**
 * Statut d'un controle. Un indicateur, s'il y en a un, decide. Sinon un
 * controle purement documentaire prend le meilleur statut de ses pieces. Tout
 * le reste est « non evalue ».
 */
export function evaluerControle(
  control: ControlMapping,
  metrics: GrcMetrics,
  pieces: PiecesOrganisation,
): { status: EvidenceStatus; score: number | null } {
  const indicateur = control.artifacts.find((a) => a.type === "metric");
  const score = indicateur ? resolveMetricValue(indicateur, metrics) : null;
  if (indicateur && score !== null)
    return { status: statusFromMetric(score, control), score };
  if (!isDocumentaryOnly(control)) return { status: "not_assessed", score };

  const statuts = control.artifacts.map((a) => statutDeLaPiece(a, pieces));
  if (statuts.includes("compliant")) return { status: "compliant", score };
  if (statuts.includes("partial")) return { status: "partial", score };
  return { status: "not_assessed", score };
}

/**
 * La phrase qui dit d'ou vient le statut, pour qui lit l'export. Null si le
 * controle ne cite ni le contrat ni le registre.
 */
export function noteDesPieces(
  control: ControlMapping,
  pieces: PiecesOrganisation,
): string | null {
  const cite = (source: ArtifactSource["source"]) =>
    control.artifacts.some((a) => a.source === source);
  const phrases: string[] = [];
  if (cite("dpa_pdf")) {
    phrases.push(
      pieces.cgvAccepteesLe
        ? `Contrat de sous-traitance (DPA) : accepté avec les CGV${
            pieces.cgvVersion ? ` (version ${pieces.cgvVersion})` : ""
          } le ${dateParis(pieces.cgvAccepteesLe)}.`
        : "Contrat de sous-traitance (DPA) : aucune acceptation en ligne enregistrée. S'il a été signé à part, la pièce est à joindre par l'organisation.",
    );
  }
  if (cite("registre_traitements_pdf")) {
    phrases.push(
      pieces.registre === "fait"
        ? "Registre des traitements : déclaré tenu par l'organisation dans son parcours RGPD."
        : pieces.registre === "en_cours"
          ? "Registre des traitements : déclaré en cours par l'organisation dans son parcours RGPD."
          : "Registre des traitements : étape du parcours RGPD non renseignée par l'organisation.",
    );
  }
  return phrases.length > 0 ? phrases.join(" ") : null;
}

/** Une preuve de l'export : un controle, son statut, ses pieces. */
export type Preuve = {
  control_ref: string;
  control_name: string;
  category?: string;
  status: EvidenceStatus;
  score?: number;
  scope_note?: string;
  artifacts: {
    type: string;
    name: string;
    value?: number;
    unit?: string;
    url?: string;
    filter?: Record<string, string | number | boolean>;
  }[];
};

/**
 * Les preuves d'un referentiel pour une organisation : ce que rendent, a
 * l'identique, la route d'export et le lot pousse vers CISO Assistant.
 */
export function construirePreuves(opts: {
  framework: FrameworkMapping;
  metrics: GrcMetrics;
  pieces: PiecesOrganisation;
  baseUrl: string;
  tenantId: string;
  controlsFilter?: Set<string> | null;
}): Preuve[] {
  const { framework, metrics, pieces, baseUrl, tenantId, controlsFilter } =
    opts;
  return framework.controls
    .filter((c) => !controlsFilter || controlsFilter.has(c.ref))
    .map((control) => {
      const { status, score } = evaluerControle(control, metrics, pieces);
      const note = [control.scopeNote, noteDesPieces(control, pieces)]
        .filter(Boolean)
        .join(" ");

      const artifacts = control.artifacts.map((a) => {
        const value =
          a.type === "metric" ? resolveMetricValue(a, metrics) : null;
        const link = resolveArtifactUrl(a, baseUrl, tenantId);
        return {
          type: a.type,
          name: a.label,
          ...(value !== null && {
            value: Math.round(value * 1000) / 10,
            unit: "%",
          }),
          ...(link && { url: link }),
          ...(a.filter && { filter: a.filter }),
        };
      });

      return {
        control_ref: control.ref,
        control_name: control.name,
        category: control.category,
        status,
        ...(score !== null && { score: Math.round(score * 100) / 100 }),
        ...(note && { scope_note: note }),
        artifacts,
      };
    });
}
