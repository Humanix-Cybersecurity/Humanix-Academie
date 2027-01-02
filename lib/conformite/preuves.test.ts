// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce qu'une preuve documentaire prouve, et ou elle mene.
//
// Jusqu'en decembre 2026, un controle dont tous les artefacts etaient des
// documents etait « conforme par construction », sans rien verifier. Pour le
// contrat de sous-traitance (DPA) et le registre des traitements, l'export
// renvoyait vers /dpa et /registre-traitements, deux pages qui n'ont jamais
// existe (404 en production) : cinq controles etaient donc declares conformes
// chez tout le monde, avec pour seule preuve un lien mort.
//
// Ces tests tiennent trois choses :
//   1. une piece que Humanix ne produit pas ne vaut preuve que si
//      l'organisation en a laisse une trace ;
//   2. toute adresse de preuve mene a une page qui existe, ancre comprise ;
//   3. la regle n'existe qu'a un endroit.

import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const base = vi.hoisted(() => ({
  tenant: null as Record<string, unknown> | null,
  etape: null as Record<string, unknown> | null,
  requetes: [] as Array<{ modele: string; args: unknown }>,
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      findUnique: async (args: unknown) => {
        base.requetes.push({ modele: "tenant", args });
        return base.tenant;
      },
    },
    etapeConformiteTenant: {
      findUnique: async (args: unknown) => {
        base.requetes.push({ modele: "etape", args });
        return base.etape;
      },
    },
  },
}));

import { resolveArtifactUrl, type GrcMetrics } from "@/lib/grc-metrics";
import {
  FRAMEWORKS,
  isDocumentaryOnly,
  statusFromMetric,
  type ArtifactSource,
  type ControlMapping,
  type EvidenceStatus,
} from "@/lib/mapping-grc";
import { resolveMetricValue } from "@/lib/grc-metrics";
import {
  ancreExiste,
  estServi,
  RACINE,
  sources,
} from "./pages-servies.test-util";
import {
  AUCUNE_PIECE,
  chargerPieces,
  construirePreuves,
  evaluerControle,
  noteDesPieces,
  statutDeLaPiece,
  type PiecesOrganisation,
} from "./preuves";
import { calculerSuiviSaison } from "./saison-prescrite";

const BASE = "https://essai.example";

function metriques(surcharge: Partial<GrcMetrics> = {}): GrcMetrics {
  return {
    tenantScore: 0.5,
    completionRate: 0.5,
    phishingReportRate: 0.5,
    totalUsers: 10,
    activeUsers: 5,
    totalEpisodes: 40,
    completedEpisodes: 20,
    certificatesCount: 2,
    marketplaceModulesActive: 1,
    modulesBySlug: {},
    modulesByCategory: {},
    prescribedSeasons: {},
    strongAuth: { activeAccounts: 10, strongAccounts: 5, rate: 0.5 },
    ...surcharge,
  };
}

const TOUTES: PiecesOrganisation = {
  cgvAccepteesLe: new Date("2026-10-01T08:00:00Z"),
  cgvVersion: "1.1",
  contratSigneLe: null,
  contratReference: null,
  registre: "fait",
};

const piece = (source: ArtifactSource["source"]): ArtifactSource => ({
  type: "document",
  source,
  label: source,
});

/** Tous les controles des sept referentiels, avec leur referentiel. */
const CONTROLES = Object.values(FRAMEWORKS).flatMap((f) =>
  f.controls.map((c) => ({ cle: `${f.ref} ${c.ref}`, controle: c })),
);

/** La regle d'avant, recopiee telle qu'elle etait ecrite a trois endroits. */
function ancienneRegle(c: ControlMapping, m: GrcMetrics): EvidenceStatus {
  const metrique = c.artifacts.find((a) => a.type === "metric");
  const valeur = metrique ? resolveMetricValue(metrique, m) : null;
  if (metrique && valeur !== null) return statusFromMetric(valeur, c);
  return isDocumentaryOnly(c) ? "compliant" : "not_assessed";
}

// Neuf controles n'ont AUCUN artefact : leur propre note les dit hors du
// perimetre de Humanix (acces Internet, segmentation du reseau, regime
// disciplinaire...). Comme `[].every(...)` vaut vrai, la regle d'avant les
// dirait « conformes par construction » dans tous les exports. Ils ne sont pas
// evalues, quelles que soient les traces de l'organisation.
const SANS_ARTEFACT = [
  { cle: "ANSSI-HG M9", statut: "not_assessed" },
  { cle: "ANSSI-HG M19", statut: "not_assessed" },
  { cle: "ANSSI-HG M20", statut: "not_assessed" },
  { cle: "ANSSI-HG M22", statut: "not_assessed" },
  { cle: "ANSSI-HG M25", statut: "not_assessed" },
  { cle: "SAPIN2 art-17-II-3", statut: "not_assessed" },
  { cle: "SAPIN2 art-17-II-7", statut: "not_assessed" },
  { cle: "SAPIN2 art-17-II-8", statut: "not_assessed" },
  { cle: "SOC2 CC1.2", statut: "not_assessed" },
];
const parCle = (a: { cle: string }, b: { cle: string }) =>
  a.cle.localeCompare(b.cle);

function changements(pieces: PiecesOrganisation, m = metriques()) {
  return CONTROLES.filter(
    ({ controle }) =>
      evaluerControle(controle, m, pieces).status !==
      ancienneRegle(controle, m),
  )
    .map(({ cle, controle }) => ({
      cle,
      statut: evaluerControle(controle, m, pieces).status as string,
    }))
    .sort(parCle);
}
const attendus = (...autres: { cle: string; statut: string }[]) =>
  [...SANS_ARTEFACT, ...autres].sort(parCle);

beforeEach(() => {
  base.tenant = null;
  base.etape = null;
  base.requetes = [];
});

describe("ce qu'une piece permet de dire pour une organisation", () => {
  it("le contrat de sous-traitance : selon l'acceptation des CGV en ligne", () => {
    // Depuis leur version 1.1, les CGV disent que le DPA est accepte avec
    // elles a la commande : leur date d'acceptation est alors la trace que
    // le produit a de ce contrat.
    expect(statutDeLaPiece(piece("dpa_pdf"), TOUTES)).toBe("compliant");
    expect(statutDeLaPiece(piece("dpa_pdf"), AUCUNE_PIECE)).toBe(
      "not_assessed",
    );
  });

  it("des CGV d'avant la 1.1 ne prouvent pas le contrat : il se signait a part", () => {
    for (const cgvVersion of ["1.0", "2026-08-14", null])
      expect(
        statutDeLaPiece(piece("dpa_pdf"), { ...TOUTES, cgvVersion }),
        String(cgvVersion),
      ).toBe("not_assessed");
  });

  it("le contrat de sous-traitance : ou selon la signature notee par l'operateur", () => {
    expect(
      statutDeLaPiece(piece("dpa_pdf"), {
        ...AUCUNE_PIECE,
        contratSigneLe: new Date("2026-08-17T00:00:00Z"),
        contratReference: "DPA-2026-003",
      }),
    ).toBe("compliant");
  });

  it("le registre : selon l'etape du parcours RGPD de l'organisation", () => {
    const avec = (registre: PiecesOrganisation["registre"]) =>
      statutDeLaPiece(piece("registre_traitements_pdf"), {
        ...AUCUNE_PIECE,
        registre,
      });
    expect(avec("fait")).toBe("compliant");
    expect(avec("en_cours")).toBe("partial");
    expect(avec("a_faire")).toBe("not_assessed");
    expect(avec("sans_objet")).toBe("not_assessed");
    expect(avec(null)).toBe("not_assessed");
  });

  it("ce que Humanix produit lui-meme existe par construction", () => {
    for (const source of [
      "audit_trail",
      "pack_nis2_pdf",
      "incident_procedure",
      "user_certificates",
      "compliance_report",
    ] as const)
      expect(statutDeLaPiece(piece(source), AUCUNE_PIECE), source).toBe(
        "compliant",
      );
  });
});

describe("statut d'un controle", () => {
  it("les controles sans aucun artefact sont ceux que leur note dit hors perimetre", () => {
    const vides = CONTROLES.filter((c) => c.controle.artifacts.length === 0);
    expect(vides.map((c) => c.cle).sort()).toEqual(
      SANS_ARTEFACT.map((c) => c.cle).sort(),
    );
    for (const { cle, controle } of vides) {
      expect(controle.scopeNote, cle).toBeTruthy();
      for (const pieces of [AUCUNE_PIECE, TOUTES])
        expect(evaluerControle(controle, metriques(), pieces).status, cle).toBe(
          "not_assessed",
        );
    }
  });

  it("avec toutes les traces, seuls ces neuf controles changent", () => {
    expect(CONTROLES.length).toBeGreaterThan(90);
    expect(changements(TOUTES)).toEqual(attendus());
  });

  it("sans aucune trace, cinq autres controles et pas un de plus cessent d'etre conformes", () => {
    expect(changements(AUCUNE_PIECE)).toEqual(
      attendus(
        { cle: "ISO27001:2022 A.6.6", statut: "not_assessed" },
        { cle: "RGPD art-5", statut: "not_assessed" },
        { cle: "RGPD art-28", statut: "not_assessed" },
        { cle: "RGPD art-30", statut: "not_assessed" },
        { cle: "SOC2 CC9.2", statut: "not_assessed" },
      ),
    );
  });

  it("CGV acceptees : les trois controles du contrat redeviennent conformes, pas ceux du registre", () => {
    expect(
      changements({
        ...AUCUNE_PIECE,
        cgvAccepteesLe: new Date(),
        cgvVersion: "1.1",
      }),
    ).toEqual(
      attendus(
        { cle: "RGPD art-5", statut: "not_assessed" },
        { cle: "RGPD art-30", statut: "not_assessed" },
      ),
    );
  });

  it("contrat signe hors du produit : memes trois controles, memes deux restes", () => {
    expect(
      changements({
        ...AUCUNE_PIECE,
        contratSigneLe: new Date("2026-08-17T00:00:00Z"),
        contratReference: "DPA-2026-003",
      }),
    ).toEqual(
      attendus(
        { cle: "RGPD art-5", statut: "not_assessed" },
        { cle: "RGPD art-30", statut: "not_assessed" },
      ),
    );
  });

  it("des CGV d'avant la 1.1, sans signature : rien ne redevient conforme", () => {
    expect(
      changements({
        ...AUCUNE_PIECE,
        cgvAccepteesLe: new Date("2026-08-17T10:00:00Z"),
        cgvVersion: "1.0",
      }),
    ).toEqual(changements(AUCUNE_PIECE));
  });

  it("registre en cours : partiel, et rien d'autre ne bouge", () => {
    expect(changements({ ...TOUTES, registre: "en_cours" })).toEqual(
      attendus(
        { cle: "RGPD art-5", statut: "partial" },
        { cle: "RGPD art-30", statut: "partial" },
      ),
    );
  });

  it("un controle qui a aussi une piece produite par Humanix reste conforme", () => {
    // ISO 27001 A.5.1 : pack NIS2 + DPA. Le pack suffit.
    const a51 = FRAMEWORKS["ISO27001:2022"].controls.find(
      (c) => c.ref === "A.5.1",
    );
    expect(a51?.artifacts.map((a) => a.source).sort()).toEqual([
      "dpa_pdf",
      "pack_nis2_pdf",
    ]);
    expect(evaluerControle(a51!, metriques(), AUCUNE_PIECE).status).toBe(
      "compliant",
    );
  });

  it("un controle a indicateur ne depend pas des pieces", () => {
    // NIS2 art-21-2-i cite le registre ET la completion d'un module.
    const c = FRAMEWORKS.NIS2.controls.find((x) => x.ref === "art-21-2-i")!;
    const m = metriques({
      prescribedSeasons: {
        "cyber-rh": calculerSuiviSaison({
          titre: "Cyber pour les RH",
          episodes: [{ id: "e1", slug: "01-onboarding-cyber" }],
          desactivee: false,
          groupes: [],
          personnes: ["u1", "u2"].map((id) => ({ id, groupes: [] })),
          terminees: [{ userId: "u1", episodeId: "e1" }],
        }),
      },
    });
    for (const pieces of [AUCUNE_PIECE, TOUTES])
      expect(evaluerControle(c, m, pieces)).toEqual({
        status: ancienneRegle(c, m),
        score: 0.5,
      });
  });

  it("un controle sans aucun artefact n'est pas « conforme par construction »", () => {
    // Avant : `[].every(...)` vaut vrai, donc un controle vide etait conforme.
    const vide: ControlMapping = {
      ref: "X.0",
      name: "Sans preuve",
      category: "Essai",
      artifacts: [],
    };
    expect(evaluerControle(vide, metriques(), TOUTES)).toEqual({
      status: "not_assessed",
      score: null,
    });
  });
});

describe("la phrase qui dit d'ou vient le statut", () => {
  const controle = (
    ...sources: ArtifactSource["source"][]
  ): ControlMapping => ({
    ref: "X.1",
    name: "Essai",
    category: "Essai",
    artifacts: sources.map(piece),
  });

  it("date et version des CGV quand elles ont ete acceptees", () => {
    expect(noteDesPieces(controle("dpa_pdf"), TOUTES)).toBe(
      "Contrat de sous-traitance (DPA) : accepté avec les CGV (version 1.1) le 01/10/2026.",
    );
  });

  it("date et reference du contrat signe hors du produit", () => {
    const signe = {
      ...AUCUNE_PIECE,
      contratSigneLe: new Date("2026-08-17T00:00:00Z"),
    };
    expect(
      noteDesPieces(controle("dpa_pdf"), {
        ...signe,
        contratReference: "DPA-2026-003",
      }),
    ).toBe(
      "Contrat de sous-traitance (DPA) : signé le 17/08/2026, hors du produit (référence : DPA-2026-003).",
    );
    expect(noteDesPieces(controle("dpa_pdf"), signe)).toBe(
      "Contrat de sous-traitance (DPA) : signé le 17/08/2026, hors du produit.",
    );
  });

  it("des CGV d'avant la 1.1 : la note dit que le contrat se signait a part", () => {
    const anciennes = {
      ...AUCUNE_PIECE,
      cgvAccepteesLe: new Date("2026-08-17T10:00:00Z"),
    };
    expect(
      noteDesPieces(controle("dpa_pdf"), { ...anciennes, cgvVersion: "1.0" }),
    ).toBe(
      "Contrat de sous-traitance (DPA) : les CGV acceptées le 17/08/2026 (version 1.0) prévoyaient un contrat signé à part, et aucune signature n'est enregistrée.",
    );
    expect(noteDesPieces(controle("dpa_pdf"), anciennes)).toBe(
      "Contrat de sous-traitance (DPA) : des CGV ont été acceptées le 17/08/2026 sans que leur version soit enregistrée, ce qui ne prouve pas le contrat, et aucune signature n'est enregistrée.",
    );
  });

  it("dit qu'aucune trace n'existe, et ce qui reste a faire", () => {
    expect(noteDesPieces(controle("dpa_pdf"), AUCUNE_PIECE)).toBe(
      "Contrat de sous-traitance (DPA) : ni acceptation en ligne ni signature enregistrée. S'il a été signé à part, Humanix en enregistre la date sur demande.",
    );
    expect(
      noteDesPieces(controle("registre_traitements_pdf"), AUCUNE_PIECE),
    ).toBe(
      "Registre des traitements : étape du parcours RGPD non renseignée par l'organisation.",
    );
  });

  it("reprend l'etat declare du registre", () => {
    const avec = (registre: PiecesOrganisation["registre"]) =>
      noteDesPieces(controle("registre_traitements_pdf"), {
        ...AUCUNE_PIECE,
        registre,
      });
    expect(avec("fait")).toBe(
      "Registre des traitements : déclaré tenu par l'organisation dans son parcours RGPD.",
    );
    expect(avec("en_cours")).toBe(
      "Registre des traitements : déclaré en cours par l'organisation dans son parcours RGPD.",
    );
  });

  it("les deux pieces, dans l'ordre, et rien pour un controle qui n'en cite aucune", () => {
    expect(
      noteDesPieces(controle("registre_traitements_pdf", "dpa_pdf"), TOUTES),
    ).toMatch(/^Contrat de sous-traitance .* Registre des traitements /);
    expect(noteDesPieces(controle("audit_trail"), TOUTES)).toBeNull();
  });
});

// Ancres citees par le code et absentes de leur page, connues et laissees :
// elles ne touchent pas aux preuves. Voir le test qui les surveille.
const ANCRES_A_CREER = ["/tarifs#pro", "/tarifs#starter"];

describe("adresses des preuves", () => {
  const artefacts = CONTROLES.flatMap(({ cle, controle }) =>
    controle.artifacts.map((a) => ({ cle, a })),
  );

  it("le contrat et le registre ont une adresse", () => {
    for (const source of ["dpa_pdf", "registre_traitements_pdf"] as const)
      expect(
        resolveArtifactUrl(piece(source), BASE, "t1"),
        source,
      ).not.toBeNull();
  });

  it("le taux d'une saison mene a la matrice ou il se verifie", () => {
    for (const source of ["saison_prescrite", "saison_tous"] as const)
      expect(resolveArtifactUrl(piece(source), BASE, "t1")).toBe(
        `${BASE}/admin/analytics/heatmap`,
      );
  });

  it("le taux d'authentification forte mene a la liste des comptes", () => {
    expect(resolveArtifactUrl(piece("strong_auth_rate"), BASE, "t1")).toBe(
      `${BASE}/admin/utilisateurs`,
    );
  });

  it("toute adresse mene a une page ou une route du service, ancre comprise", () => {
    // Avant : /registre-traitements et /dpa, 404 en production.
    const adresses = new Set(
      artefacts
        .map(({ a }) => resolveArtifactUrl(a, BASE, "t1"))
        .filter((u): u is string => u !== null),
    );
    expect(adresses.size).toBeGreaterThanOrEqual(6);
    for (const adresse of adresses) {
      expect(adresse.startsWith(`${BASE}/`), adresse).toBe(true);
      const [chemin, ancre] = adresse.slice(BASE.length).split("#");
      expect(estServi(chemin), adresse).toBe(true);
      if (ancre) expect(ancreExiste(chemin, ancre), adresse).toBe(true);
    }
  });

  it("le verificateur d'ancres distingue une ancre presente d'une absente", () => {
    expect(ancreExiste("/securite", "rgpd")).toBe(true);
    expect(ancreExiste("/securite", "dpa")).toBe(false);
    expect(ancreExiste("/page-absente", "rgpd")).toBe(false);
  });

  it("toute ancre interne citee par le code existe dans sa page", () => {
    // Une ancre absente ne fait pas d'erreur : le navigateur s'arrete en
    // haut de la page. Avant : /securite#dpa (console DPO, reponse de la
    // route dpo-export, page des outils de confidentialite) et
    // /tarifs#pack-nis2.
    const citees = new Map<string, string>();
    for (const fichier of sources("app", "components", "lib")) {
      const texte = readFileSync(fichier, "utf8");
      // "/page#ancre", `${baseUrl}/page#ancre` ou l'adresse complete. La
      // racine seule est ecartee : « /#organization » est un identifiant de
      // donnees structurees, pas une ancre.
      for (const m of texte.matchAll(
        /(?:["'`}]|https:\/\/humanix-academie\.fr)(\/[a-z0-9][a-z0-9/-]*)#([A-Za-z0-9_-]+)["'`]/g,
      ))
        citees.set(`${m[1]}#${m[2]}`, path.relative(RACINE, fichier));
    }
    expect([...citees.keys()]).toContain("/securite#rgpd");
    for (const [cible, fichier] of citees) {
      if (ANCRES_A_CREER.includes(cible)) continue;
      const [chemin, ancre] = cible.split("#");
      expect(ancreExiste(chemin, ancre), `${cible} (cité par ${fichier})`).toBe(
        true,
      );
    }
  });

  it("les ancres connues pour manquer manquent toujours", () => {
    // La page des tarifs n'a pas d'ancre par offre : les boutons « Voir
    // l'offre Pro » des verrous d'offre et les liens de l'audit flash y
    // arrivent en haut de page. Le jour où ces ancres existent, ce test
    // échoue : retirer alors l'exception, pour que le test du dessus les
    // garde.
    for (const cible of ANCRES_A_CREER) {
      const [chemin, ancre] = cible.split("#");
      expect(estServi(chemin), cible).toBe(true);
      expect(ancreExiste(chemin, ancre), cible).toBe(false);
    }
  });
});

describe("preuves d'un referentiel", () => {
  const rgpd = (pieces: PiecesOrganisation, filtre?: Set<string>) =>
    construirePreuves({
      framework: FRAMEWORKS.RGPD,
      metrics: metriques(),
      pieces,
      baseUrl: BASE,
      tenantId: "t1",
      controlsFilter: filtre,
    });

  it("une preuve par controle, avec statut, pieces et adresses", () => {
    const preuves = rgpd(TOUTES);
    expect(preuves.map((p) => p.control_ref)).toEqual(
      FRAMEWORKS.RGPD.controls.map((c) => c.ref),
    );
    const art30 = preuves.find((p) => p.control_ref === "art-30")!;
    expect(art30.status).toBe("compliant");
    expect(art30.artifacts).toEqual([
      expect.objectContaining({
        type: "document",
        url: `${BASE}/admin/conformite-rgpd`,
      }),
    ]);
    const art28 = preuves.find((p) => p.control_ref === "art-28")!;
    expect(art28.artifacts[0].url).toBe(`${BASE}/securite#rgpd`);
  });

  it("la note de portee dit d'ou vient le statut", () => {
    const sans = rgpd(AUCUNE_PIECE);
    const art28 = sans.find((p) => p.control_ref === "art-28")!;
    expect(art28.status).toBe("not_assessed");
    expect(art28.scope_note).toContain(
      "ni acceptation en ligne ni signature enregistrée",
    );
    const avec = rgpd(TOUTES).find((p) => p.control_ref === "art-28")!;
    expect(avec.scope_note).toContain("accepté avec les CGV");
  });

  it("garde la note de portee du referentiel devant celle des pieces", () => {
    const cc92 = construirePreuves({
      framework: FRAMEWORKS.SOC2,
      metrics: metriques(),
      pieces: TOUTES,
      baseUrl: BASE,
      tenantId: "t1",
    }).find((p) => p.control_ref === "CC9.2")!;
    const statique = FRAMEWORKS.SOC2.controls.find(
      (c) => c.ref === "CC9.2",
    )!.scopeNote!;
    expect(cc92.scope_note?.startsWith(statique)).toBe(true);
    expect(cc92.scope_note).toContain("accepté avec les CGV");
  });

  it("le filtre ne rend que les controles demandes", () => {
    expect(rgpd(TOUTES, new Set(["art-30"])).map((p) => p.control_ref)).toEqual(
      ["art-30"],
    );
  });
});

describe("libelles des pieces", () => {
  it("aucun libelle n'affirme une signature que rien ne verifie", () => {
    // Avant : « DPA signé par le client », « Contrat de sous-traitance DPA
    // signé », « DPA signé avec tous les sous-traitants (Scaleway, Mollie,
    // Mistral, OVH) ».
    for (const { cle, controle } of CONTROLES)
      for (const a of controle.artifacts)
        if (a.source === "dpa_pdf" || a.source === "registre_traitements_pdf")
          expect(a.label, cle).not.toMatch(/sign[ée]/i);
  });

  it("le controle SOC 2 sur les fournisseurs ne cite que les sous-traitants publies", () => {
    const cc92 = FRAMEWORKS.SOC2.controls.find((c) => c.ref === "CC9.2")!;
    const securite = readFileSync(
      path.join(RACINE, "app/securite/page.tsx"),
      "utf8",
    );
    const texte = `${cc92.artifacts.map((a) => a.label).join(" ")} ${cc92.scopeNote ?? ""}`;
    for (const nom of [
      "Scaleway",
      "Mollie",
      "Mistral",
      "OVH",
      "Qonto",
      "Dougs",
    ])
      if (texte.includes(nom)) expect(securite, nom).toContain(nom);
    expect(texte).not.toMatch(/tous sous-traitants/i);
  });
});

describe("chargement des traces", () => {
  it("lit la date des CGV et l'etape du registre de CETTE organisation", async () => {
    base.tenant = {
      cgvVersion: "1.1",
      cgvAcceptedAt: new Date("2026-10-01T08:00:00Z"),
      dpaSignedAt: new Date("2026-08-17T00:00:00Z"),
      dpaReference: "DPA-2026-003",
    };
    base.etape = { statut: "en_cours" };
    expect(await chargerPieces("t1")).toEqual({
      cgvAccepteesLe: new Date("2026-10-01T08:00:00Z"),
      cgvVersion: "1.1",
      contratSigneLe: new Date("2026-08-17T00:00:00Z"),
      contratReference: "DPA-2026-003",
      registre: "en_cours",
    });
    expect(base.requetes).toEqual([
      {
        modele: "tenant",
        args: {
          where: { id: "t1" },
          select: {
            cgvVersion: true,
            cgvAcceptedAt: true,
            dpaSignedAt: true,
            dpaReference: true,
          },
        },
      },
      {
        modele: "etape",
        args: {
          where: {
            tenantId_cle: { tenantId: "t1", cle: "registre-traitements" },
          },
          select: { statut: true },
        },
      },
    ]);
  });

  it("rien en base : aucune piece", async () => {
    expect(await chargerPieces("inconnu")).toEqual(AUCUNE_PIECE);
  });

  it("un statut inconnu du catalogue ne vaut pas preuve", async () => {
    base.tenant = { cgvVersion: null, cgvAcceptedAt: null };
    base.etape = { statut: "valide_par_magie" };
    expect((await chargerPieces("t1")).registre).toBeNull();
  });
});

describe("une seule regle", () => {
  it("le statut documentaire n'est decide qu'ici", () => {
    // La regle etait recopiee dans la route d'export, le lot CISO Assistant
    // et la console de conformite : corriger l'une oubliait les autres.
    const appelants = sources("app", "components", "lib")
      .filter((f) => /\bisDocumentaryOnly\(/.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(RACINE, f))
      .sort();
    expect(appelants).toEqual([
      "lib/conformite/preuves.ts",
      "lib/mapping-grc.ts",
    ]);
  });

  it("la cle de l'etape lue est bien celle du catalogue du parcours RGPD", () => {
    const catalogue = readFileSync(
      path.join(RACINE, "lib/conformite-rgpd/catalogue.ts"),
      "utf8",
    );
    expect(catalogue).toContain('cle: "registre-traitements"');
  });
});
