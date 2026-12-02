// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le contrat de sous-traitance (DPA) : ce qui en vaut preuve, et qui peut en
// laisser la trace.
//
// Les CGV distinguent deux chemins (app/cgv/page.tsx) : l'offre souscrite en
// ligne, ou le contrat « est accepte avec les presentes CGV lors de la
// commande », et les contrats Enterprise et revendeurs, ou il « est signe
// avant la mise en service ». Ce n'est vrai que depuis leur version 1.1 :
// avant, le contrat etait toujours signe a part.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CGV_PREMIERE_VERSION_AVEC_CONTRAT,
  CGV_VERSION,
  DOCUMENTS_LEGAUX,
  cgvEmportentLeContrat,
} from "./versions";
import {
  abonneeEnLigne,
  cgvEnVigueurAcceptees,
  phraseAcceptationCgv,
  preuveDuContrat,
  validerContratSigne,
} from "./contrat-sous-traitance";

const SANS_TRACE = {
  cgvVersion: null,
  cgvAcceptedAt: null,
  dpaSignedAt: null,
  dpaReference: null,
};

describe("quelles CGV emportent le contrat de sous-traitance", () => {
  it("a partir de la version 1.1, pas avant", () => {
    expect(CGV_PREMIERE_VERSION_AVEC_CONTRAT).toBe("1.1");
    expect(cgvEmportentLeContrat("1.1")).toBe(true);
    expect(cgvEmportentLeContrat("1.2")).toBe(true);
    expect(cgvEmportentLeContrat("2.0")).toBe(true);
    expect(cgvEmportentLeContrat("1.0")).toBe(false);
    expect(cgvEmportentLeContrat("0.9")).toBe(false);
  });

  it("compare des nombres, pas des chaines : 1.10 vient apres 1.9", () => {
    expect(cgvEmportentLeContrat("1.10")).toBe(true);
    expect(cgvEmportentLeContrat("1.9")).toBe(true);
    expect(cgvEmportentLeContrat("10.0")).toBe(true);
  });

  it("une version absente ou illisible n'emporte rien", () => {
    for (const version of [
      null,
      undefined,
      "",
      "v1.1",
      "2026-08-14",
      "1",
      "1.1.0",
      " 1.1",
    ])
      expect(cgvEmportentLeContrat(version), String(version)).toBe(false);
  });

  it("les CGV en vigueur l'emportent, et leur texte le dit", () => {
    expect(cgvEmportentLeContrat(CGV_VERSION)).toBe(true);
    const page = readFileSync(
      join(process.cwd(), "app/cgv/page.tsx"),
      "utf8",
    ).replace(/\s+/g, " ");
    expect(page).toContain(
      "il est accepté avec les présentes CGV lors de la commande",
    );
    expect(page).toContain("il est signé avant la mise en service");
  });
});

describe("ce qui vaut preuve du contrat", () => {
  const signe = new Date("2026-08-17T00:00:00Z");
  const accepte = new Date("2026-10-01T08:00:00Z");

  it("rien d'enregistre : aucune preuve", () => {
    expect(preuveDuContrat(SANS_TRACE)).toBeNull();
  });

  it("des CGV acceptees en ligne, dans une version qui emporte le contrat", () => {
    expect(
      preuveDuContrat({
        ...SANS_TRACE,
        cgvVersion: "1.1",
        cgvAcceptedAt: accepte,
      }),
    ).toEqual({ par: "cgv", le: accepte, version: "1.1" });
  });

  it("des CGV d'avant la 1.1 ne prouvent pas le contrat : il se signait a part", () => {
    expect(
      preuveDuContrat({
        ...SANS_TRACE,
        cgvVersion: "1.0",
        cgvAcceptedAt: new Date("2026-08-17T10:00:00Z"),
      }),
    ).toBeNull();
  });

  it("une date d'acceptation sans version ne prouve rien", () => {
    expect(
      preuveDuContrat({ ...SANS_TRACE, cgvAcceptedAt: accepte }),
    ).toBeNull();
  });

  it("un contrat signe hors du produit, note par l'operateur", () => {
    expect(
      preuveDuContrat({
        ...SANS_TRACE,
        dpaSignedAt: signe,
        dpaReference: "DPA-2026-003",
      }),
    ).toEqual({ par: "signature", le: signe, reference: "DPA-2026-003" });
  });

  it("la signature prime sur l'acceptation en ligne : c'est la piece la plus precise", () => {
    expect(
      preuveDuContrat({
        cgvVersion: "1.1",
        cgvAcceptedAt: accepte,
        dpaSignedAt: signe,
        dpaReference: null,
      }),
    ).toEqual({ par: "signature", le: signe, reference: null });
  });
});

describe("qui peut accepter les CGV en ligne", () => {
  it("une organisation abonnee en ligne : celle que Mollie preleve", () => {
    expect(abonneeEnLigne({ paymentProvider: "mollie" })).toBe(true);
    expect(abonneeEnLigne({ paymentProvider: null })).toBe(false);
    expect(abonneeEnLigne({ paymentProvider: "" })).toBe(false);
    expect(abonneeEnLigne({ paymentProvider: "virement" })).toBe(false);
  });

  it("la version en vigueur est acceptee si c'est elle, avec sa date", () => {
    const le = new Date("2026-10-01T08:00:00Z");
    expect(
      cgvEnVigueurAcceptees({ cgvVersion: CGV_VERSION, cgvAcceptedAt: le }),
    ).toBe(true);
    expect(
      cgvEnVigueurAcceptees({ cgvVersion: "1.0", cgvAcceptedAt: le }),
    ).toBe(false);
    expect(
      cgvEnVigueurAcceptees({ cgvVersion: CGV_VERSION, cgvAcceptedAt: null }),
    ).toBe(false);
    expect(
      cgvEnVigueurAcceptees({ cgvVersion: null, cgvAcceptedAt: null }),
    ).toBe(false);
  });
});

describe("la phrase que la personne accepte", () => {
  it("nomme l'organisation, la version, sa date et le contrat", () => {
    expect(phraseAcceptationCgv("Mairie de Lodève")).toBe(
      `Au nom de Mairie de Lodève, j'accepte les conditions générales de vente dans leur version ${DOCUMENTS_LEGAUX.cgv.version} du ${DOCUMENTS_LEGAUX.cgv.date}, et le contrat de sous-traitance (article 28 du RGPD) qui en fait partie.`,
    );
  });

  it("au 2 decembre 2026 : version 1.1 du 27/09/2026", () => {
    expect(phraseAcceptationCgv("Entreprise Exemple")).toBe(
      "Au nom de Entreprise Exemple, j'accepte les conditions générales de vente dans leur version 1.1 du 27/09/2026, et le contrat de sous-traitance (article 28 du RGPD) qui en fait partie.",
    );
  });
});

describe("ce que l'operateur note d'un contrat signe hors du produit", () => {
  const aujourdHui = new Date("2026-12-02T09:00:00Z");

  it("une date de signature et une reference", () => {
    expect(
      validerContratSigne(
        { date: "2026-08-17", reference: "  DPA signé, classeur 2026-08  " },
        aujourdHui,
      ),
    ).toEqual({
      ok: true,
      valeur: {
        signeLe: new Date("2026-08-17T00:00:00.000Z"),
        reference: "DPA signé, classeur 2026-08",
      },
    });
  });

  it("le jour meme est admis, le lendemain non", () => {
    expect(
      validerContratSigne({ date: "2026-12-02", reference: "r" }, aujourdHui)
        .ok,
    ).toBe(true);
    expect(
      validerContratSigne({ date: "2026-12-03", reference: "r" }, aujourdHui),
    ).toEqual({
      ok: false,
      erreur: "La date de signature ne peut pas être dans le futur.",
    });
  });

  it.each(["", "17/08/2026", "2026-8-17", "2026-13-01", "2026-02-30", "hier"])(
    "une date illisible est refusee : %s",
    (date) => {
      expect(validerContratSigne({ date, reference: "r" }, aujourdHui)).toEqual(
        {
          ok: false,
          erreur: "Date de signature attendue au format AAAA-MM-JJ.",
        },
      );
    },
  );

  it("la reference est obligatoire : c'est elle qui dit quelle piece le prouve", () => {
    for (const reference of ["", "   ", null])
      expect(
        validerContratSigne({ date: "2026-08-17", reference }, aujourdHui),
      ).toEqual({
        ok: false,
        erreur:
          "Référence attendue : où la pièce signée est conservée, ou son numéro.",
      });
  });

  it("la reference est bornee a 200 caracteres", () => {
    const res = validerContratSigne(
      { date: "2026-08-17", reference: "x".repeat(500) },
      aujourdHui,
    );
    expect(res.ok && res.valeur.reference.length).toBe(200);
  });
});

describe("ce que le schema et la specification en disent", () => {
  const lire = (chemin: string) =>
    readFileSync(join(process.cwd(), chemin), "utf8");

  it("le schema porte les quatre colonnes du contrat signe, toutes facultatives", () => {
    // Le schema n'evolue que par ajout : une colonne obligatoire ferait
    // echouer la livraison sur une base qui a deja des organisations.
    const schema = lire("prisma/schema.prisma");
    const modele = schema.slice(
      schema.indexOf("model Tenant {"),
      schema.indexOf("\n}", schema.indexOf("model Tenant {")),
    );
    for (const [colonne, type] of [
      ["dpaSignedAt", "DateTime?"],
      ["dpaReference", "String?"],
      ["dpaRecordedAt", "DateTime?"],
      ["dpaRecordedBy", "String?"],
    ])
      expect(modele, colonne).toMatch(
        new RegExp(`\\n\\s+${colonne}\\s+${type.replace("?", "\\?")}\\n`),
      );
  });

  it("la specification de l'API dit les deux traces qui valent preuve", () => {
    const spec = lire("lib/openapi/spec.ts");
    expect(spec).toContain(
      `acceptées en ligne en version ${CGV_PREMIERE_VERSION_AVEC_CONTRAT} ou suivante`,
    );
    expect(spec).toContain(
      "un contrat signé à part dont Humanix a enregistré la date",
    );
  });
});
