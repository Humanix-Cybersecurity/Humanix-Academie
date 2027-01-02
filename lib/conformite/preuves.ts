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
//     Enterprise et les revendeurs. Deux traces en valent donc preuve
//     (lib/legal/contrat-sous-traitance.ts) : la date d'acceptation en ligne
//     de CGV qui l'emportent, c'est-a-dire en version 1.1 ou suivante
//     (Tenant.cgvAcceptedAt), ou la date de signature notee par l'operateur
//     de la plateforme (Tenant.dpaSignedAt) ;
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
import { mesurerSaison } from "@/lib/conformite/saison-prescrite";
import { db } from "@/lib/db";
import { preuveDuContrat } from "@/lib/legal/contrat-sous-traitance";
import {
  resolveArtifactUrl,
  resolveMetricValue,
  type GrcMetrics,
} from "@/lib/grc-metrics";
import {
  estIndicateurDeSaison,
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
  /**
   * Acceptation en ligne des CGV. Elles n'emportent le contrat de
   * sous-traitance qu'a partir de leur version 1.1.
   */
  cgvAccepteesLe: Date | null;
  cgvVersion: string | null;
  /** Contrat signe hors du produit, note par l'operateur de la plateforme. */
  contratSigneLe: Date | null;
  contratReference: string | null;
  /** Etat declare de l'etape « registre » du parcours RGPD. */
  registre: StatutEtape | null;
};

export const AUCUNE_PIECE: PiecesOrganisation = {
  cgvAccepteesLe: null,
  cgvVersion: null,
  contratSigneLe: null,
  contratReference: null,
  registre: null,
};

/** La preuve du contrat de sous-traitance que ces traces constituent. */
function contrat(pieces: PiecesOrganisation) {
  return preuveDuContrat({
    cgvVersion: pieces.cgvVersion,
    cgvAcceptedAt: pieces.cgvAccepteesLe,
    dpaSignedAt: pieces.contratSigneLe,
    dpaReference: pieces.contratReference,
  });
}

export async function chargerPieces(
  tenantId: string,
): Promise<PiecesOrganisation> {
  const [tenant, etape] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        cgvVersion: true,
        cgvAcceptedAt: true,
        dpaSignedAt: true,
        dpaReference: true,
      },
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
    contratSigneLe: tenant?.dpaSignedAt ?? null,
    contratReference: tenant?.dpaReference ?? null,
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
      return contrat(pieces) ? "compliant" : "not_assessed";
    case "registre_traitements_pdf":
      if (pieces.registre === "fait") return "compliant";
      if (pieces.registre === "en_cours") return "partial";
      return "not_assessed";
    default:
      // Produit par Humanix pour chaque organisation : existe par construction.
      return "compliant";
  }
}

/** Le premier indicateur d'un controle decide ; les suivants sont affiches. */
const indicateurQuiDecide = (control: ControlMapping) =>
  control.artifacts.find((a) => a.type === "metric");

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
  const indicateur = indicateurQuiDecide(control);
  const score = indicateur ? resolveMetricValue(indicateur, metrics) : null;
  if (indicateur && score !== null)
    return { status: statusFromMetric(score, control), score };
  if (!isDocumentaryOnly(control)) return { status: "not_assessed", score };

  const statuts = control.artifacts.map((a) => statutDeLaPiece(a, pieces));
  if (statuts.includes("compliant")) return { status: "compliant", score };
  if (statuts.includes("partial")) return { status: "partial", score };
  return { status: "not_assessed", score };
}

/** Ce que le produit sait du contrat de sous-traitance, en une phrase. */
function noteDuContrat(pieces: PiecesOrganisation): string {
  const preuve = contrat(pieces);
  if (preuve?.par === "signature")
    return `Contrat de sous-traitance (DPA) : signé le ${dateParis(preuve.le)}, hors du produit${
      preuve.reference ? ` (référence : ${preuve.reference})` : ""
    }.`;
  if (preuve?.par === "cgv")
    return `Contrat de sous-traitance (DPA) : accepté avec les CGV (version ${preuve.version}) le ${dateParis(preuve.le)}.`;
  // Des CGV acceptees, mais qui n'emportent pas le contrat.
  if (pieces.cgvAccepteesLe)
    return pieces.cgvVersion
      ? `Contrat de sous-traitance (DPA) : les CGV acceptées le ${dateParis(pieces.cgvAccepteesLe)} (version ${pieces.cgvVersion}) prévoyaient un contrat signé à part, et aucune signature n'est enregistrée.`
      : `Contrat de sous-traitance (DPA) : des CGV ont été acceptées le ${dateParis(pieces.cgvAccepteesLe)} sans que leur version soit enregistrée, ce qui ne prouve pas le contrat, et aucune signature n'est enregistrée.`;
  return "Contrat de sous-traitance (DPA) : ni acceptation en ligne ni signature enregistrée. S'il a été signé à part, Humanix en enregistre la date sur demande.";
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
  if (cite("dpa_pdf")) phrases.push(noteDuContrat(pieces));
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

/**
 * La phrase qui dit quelle saison a ete mesuree, et sur qui, ou pourquoi elle
 * ne l'a pas ete. Elle reprend le libelle de l'indicateur : la console montre
 * cette note sans la liste des artefacts. Null si ce n'est pas une saison qui
 * decide du statut du controle.
 */
export function noteDeLaSaison(
  control: ControlMapping,
  metrics: GrcMetrics,
): string | null {
  const indicateur = indicateurQuiDecide(control);
  if (!indicateur || !estIndicateurDeSaison(indicateur)) return null;
  const nonEvalue = (raison: string) =>
    `${indicateur.label} : non évalué, ${raison}.`;
  const suivi = metrics.prescribedSeasons[String(indicateur.filter?.saison)];
  if (!suivi) return nonEvalue("saison absente du catalogue de l'organisation");
  if (!suivi.active) return nonEvalue("saison désactivée par l'organisation");
  if (suivi.episodes === 0) return nonEvalue("saison sans module publié");
  const { people, modules, completed } = mesurerSaison(indicateur, suivi);
  if (modules === 0) return nonEvalue("module absent de la saison");
  const tous = indicateur.source === "saison_tous";
  if (people === 0)
    return nonEvalue(
      suivi.targeted && !tous
        ? "saison prescrite à des groupes sans compte actif d'apprenant ou d'encadrement"
        : "aucun compte actif à former",
    );
  const calcule = (sur: string) =>
    `${indicateur.label}, calculé sur ${sur} (${people} personne${people > 1 ? "s" : ""}, modules terminés : ${completed} sur ${people * modules}).`;
  if (tous)
    return calcule(
      suivi.targeted
        ? "toute l'organisation, même si la saison n'est prescrite qu'à certains groupes"
        : "toute l'organisation",
    );
  return suivi.targeted
    ? calcule("les groupes à qui la saison est prescrite")
    : `${calcule("toute l'organisation, car la saison n'est prescrite à aucun groupe")} La prescrire aux seules personnes concernées limite le calcul à ce public.`;
}

/**
 * La phrase qui dit combien de comptes ont une authentification forte, et ce
 * que ce compte ne dit pas. Null si ce n'est pas elle qui decide du statut.
 */
export function noteDeLAuthentificationForte(
  control: ControlMapping,
  metrics: GrcMetrics,
): string | null {
  const indicateur = indicateurQuiDecide(control);
  if (indicateur?.source !== "strong_auth_rate") return null;
  const { activeAccounts, strongAccounts } = metrics.strongAuth;
  if (activeAccounts === 0)
    return `${indicateur.label} : non évalué, aucun compte actif.`;
  return `${indicateur.label}, calculé sur tous les comptes actifs, administration comprise : ${strongAccounts} sur ${activeAccounts}. Un code TOTP sans mot de passe n'est pas compté : il vient après un lien reçu par e-mail ou un compte externe, et le lien comme le code sont des choses que l'on possède, pas deux facteurs différents. Reste la protection de la messagerie ou du compte externe par lequel on entre, que Humanix ne voit pas.`;
}

/**
 * La note de portee d'un controle, suivie de ce qui dit d'ou vient son
 * statut. L'ecran, l'export et CISO Assistant racontent la meme chose.
 */
export function noteDuControle(
  control: ControlMapping,
  metrics: GrcMetrics,
  pieces: PiecesOrganisation,
): string | undefined {
  return (
    [
      control.scopeNote,
      noteDesPieces(control, pieces),
      noteDeLaSaison(control, metrics),
      noteDeLAuthentificationForte(control, metrics),
    ]
      .filter(Boolean)
      .join(" ") || undefined
  );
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
      const note = noteDuControle(control, metrics, pieces);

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
