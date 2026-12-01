// SPDX-License-Identifier: AGPL-3.0-or-later
// Formatter OSCAL v1.1.2 (NIST Open Security Controls Assessment Language).
// Sortie : Assessment Results Model.
// Reference : https://pages.nist.gov/OSCAL/reference/latest/assessment-results/json-outline/
//
// Pourquoi OSCAL ? C'est le format pivot du NIST pour echanger des preuves de
// conformite entre outils GRC.
//
// Ce qui est verifie : le document est valide au schema JSON officiel du
// modele (oscal_assessment-results_schema.json, 1.1.2), et lib/oscal.test.ts
// en tient les regles (objets fermes, etats admis, aucun tableau vide). Son
// import dans un outil tiers n'a pas ete essaye.
//
// Mapping de notre modele Humanix vers OSCAL :
//  - controle evalue         -> un "finding", cite dans "include-controls"
//  - statut compliant        -> finding.target.status.state = "satisfied"
//  - statut partial / non    -> finding.target.status.state = "not-satisfied"
//  - statut not_assessed     -> aucun finding : le modele n'a que deux etats.
//                               Le controle est cite dans "exclude-controls".
//  - artifacts (pdf, urls)   -> "observation.relevant-evidence"
//  - plan d'evaluation       -> il n'y en a pas au format OSCAL : "import-ap"
//                               designe la ressource "back-matter" qui decrit
//                               la methode.

import crypto from "crypto";
import type { FrameworkMapping, EvidenceStatus } from "@/lib/mapping-grc";

const OSCAL_VERSION = "1.1.2";
const HUMANIX_PARTY_UUID = "00000000-0000-4000-8000-000000000001";
// Page publique qui documente la route d'export. lib/oscal.test.ts verifie
// qu'elle existe : un lien du document ne doit jamais repondre 404.
const PAGE_DE_L_EXPORT = "/integrations/api";

export type OscalEvidence = {
  control_ref: string;
  control_name: string;
  category?: string;
  status: EvidenceStatus;
  score?: number;
  scope_note?: string;
  artifacts: Array<{
    type: string;
    name: string;
    value?: number;
    unit?: string;
    url?: string;
  }>;
};

export type OscalTenant = { id: string; name: string };

/**
 * Genere un UUID v4 deterministe a partir d'une cle (pour stabilite des
 * exports successifs). On hash MD5 pour produire 16 octets puis on force
 * les bits de version (4) et variant (RFC 4122).
 */
function uuidFromKey(key: string): string {
  const hash = crypto.createHash("md5").update(key).digest();
  // Force version 4
  hash[6] = (hash[6] & 0x0f) | 0x40;
  // Force variant RFC 4122
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Le modele n'admet que deux etats pour un constat. Un controle non evalue
 * n'en a donc aucun : il n'a pas de constat (cf. `estEvalue`).
 */
function statusToOscalState(
  status: Exclude<EvidenceStatus, "not_assessed">,
): "satisfied" | "not-satisfied" {
  return status === "compliant" ? "satisfied" : "not-satisfied";
}

type Evaluee = OscalEvidence & {
  status: Exclude<EvidenceStatus, "not_assessed">;
};

function estEvalue(e: OscalEvidence): e is Evaluee {
  return e.status !== "not_assessed";
}

/** Le modele refuse un tableau vide : la propriete est alors omise. */
function siNonVide<C extends string, T>(
  cle: C,
  valeurs: T[],
): Partial<Record<C, T[]>> {
  return valeurs.length > 0 ? ({ [cle]: valeurs } as Record<C, T[]>) : {};
}

/**
 * Construit un Assessment Results OSCAL pour un export d'evidence Humanix.
 */
export function buildOscalAssessmentResults(args: {
  tenant: OscalTenant;
  framework: FrameworkMapping;
  evidences: OscalEvidence[];
  generatedAt: Date;
  baseUrl: string;
}): Record<string, unknown> {
  const { tenant, framework, evidences, generatedAt, baseUrl } = args;
  const arUuid = uuidFromKey(
    `humanix-ar-${tenant.id}-${framework.ref}-${generatedAt.toISOString()}`,
  );
  const resultUuid = uuidFromKey(`${arUuid}-result`);
  // La methode ne change ni avec la date ni avec l'organisation : sa ressource
  // garde le meme identifiant d'un export a l'autre, pour un referentiel donne.
  const methodeUuid = uuidFromKey(`humanix-methode-${framework.ref}`);

  const observations = evidences.flatMap((e, idx) =>
    e.artifacts
      .filter((a) => a.url || a.value !== undefined)
      .map((a, j) => ({
        uuid: uuidFromKey(`${arUuid}-obs-${idx}-${j}`),
        title: a.name,
        description: a.url
          ? `Lien vers la preuve : ${a.url}`
          : `Mesure : ${a.value} ${a.unit ?? ""}`,
        methods: ["EXAMINE"],
        types: ["evidence"],
        collected: generatedAt.toISOString(),
        ...(a.url && {
          "relevant-evidence": [{ href: a.url, description: a.name }],
        }),
        props: [
          { name: "humanix.control-ref", value: e.control_ref },
          { name: "humanix.artifact-type", value: a.type },
          ...(a.value !== undefined
            ? [{ name: "humanix.metric-value", value: String(a.value) }]
            : []),
        ],
      })),
  );

  // L'indice reste celui de la preuve dans l'export : l'identifiant d'un
  // constat ne depend pas du nombre de controles non evalues avant lui.
  const findings = evidences.flatMap((e, idx) =>
    estEvalue(e)
      ? [
          {
            uuid: uuidFromKey(`${arUuid}-finding-${idx}`),
            title: `${e.control_ref} - ${e.control_name}`,
            description:
              e.scope_note ??
              `Évaluation automatique Humanix Académie pour le contrôle ${e.control_ref}.`,
            target: {
              type: "objective-id",
              "target-id": e.control_ref,
              status: { state: statusToOscalState(e.status) },
              ...(e.score !== undefined && {
                props: [{ name: "humanix.score", value: String(e.score) }],
              }),
            },
            ...siNonVide(
              "related-observations",
              observations
                .filter((o) =>
                  o.props.some(
                    (p) =>
                      p.name === "humanix.control-ref" &&
                      p.value === e.control_ref,
                  ),
                )
                .map((o) => ({ "observation-uuid": o.uuid })),
            ),
          },
        ]
      : [],
  );

  const evalues = evidences.filter(estEvalue);
  const nonEvalues = evidences.filter((e) => !estEvalue(e));

  return {
    "assessment-results": {
      uuid: arUuid,
      metadata: {
        title: `Humanix Académie - Assessment Results - ${framework.title}`,
        "last-modified": generatedAt.toISOString(),
        version: "1.0.0",
        "oscal-version": OSCAL_VERSION,
        parties: [
          {
            uuid: HUMANIX_PARTY_UUID,
            type: "organization",
            name: "Humanix-Cybersecurity",
            "email-addresses": ["security@humanix-cybersecurity.fr"],
            addresses: [
              {
                type: "work",
                "addr-lines": ["16 Rue Joseph Loiret"],
                city: "Ales",
                "postal-code": "30100",
                country: "FR",
              },
            ],
            links: [{ href: baseUrl, "media-type": "text/html" }],
          },
        ],
      },
      // Le modele exige ce lien vers le plan d'evaluation. Humanix n'en publie
      // aucun au format OSCAL : le lien designe donc, dans le document meme,
      // la ressource qui decrit la methode (cf. back-matter plus bas).
      "import-ap": {
        href: `#${methodeUuid}`,
        remarks:
          "Humanix Académie ne publie pas de plan d'évaluation au format OSCAL. Ce lien désigne, dans back-matter, la ressource qui décrit la méthode d'évaluation.",
      },
      results: [
        {
          uuid: resultUuid,
          title: `Résultats d'évaluation - ${tenant.name}`,
          description: `Résultats automatisés générés par Humanix Académie pour le tenant ${tenant.name} sur le référentiel ${framework.ref}.`,
          start: generatedAt.toISOString(),
          end: generatedAt.toISOString(),
          // Les controles de CET export, pas tous ceux du referentiel : le
          // parametre `controls` de la route peut n'en demander que certains.
          "reviewed-controls": {
            "control-selections": [
              {
                description:
                  `Contrôles de ${framework.ref} évalués par Humanix Académie dans cet export.` +
                  (nonEvalues.length > 0
                    ? " Les contrôles exclus n'ont pas pu être évalués : indicateur ou seuil absent."
                    : ""),
                ...siNonVide(
                  "include-controls",
                  evalues.map((e) => ({ "control-id": e.control_ref })),
                ),
                ...siNonVide(
                  "exclude-controls",
                  nonEvalues.map((e) => ({ "control-id": e.control_ref })),
                ),
              },
            ],
          },
          ...siNonVide("observations", observations),
          ...siNonVide("findings", findings),
        },
      ],
      "back-matter": {
        resources: [
          {
            uuid: methodeUuid,
            title: `Méthode d'évaluation Humanix Académie - ${framework.title}`,
            description:
              "Évaluation automatique : il n'existe pas de plan d'évaluation au format OSCAL. Pour chaque contrôle, Humanix Académie compare un indicateur mesuré dans l'organisation aux seuils fixés pour ce contrôle. Un contrôle qui ne repose que sur des documents est tenu pour satisfait quand Humanix Académie produit lui-même la pièce, ou quand l'organisation en a laissé une trace : acceptation des conditions générales pour le contrat de sous-traitance, étape de son parcours RGPD pour le registre des traitements. Un contrôle sans indicateur, sans seuil ou sans pièce n'est pas évalué.",
            rlinks: [
              {
                href: `${baseUrl}${PAGE_DE_L_EXPORT}`,
                "media-type": "text/html",
              },
            ],
          },
        ],
      },
    },
  };
}
