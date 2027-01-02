// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que la base sait ranger dans un texte (lib/scim/storable.ts), puis ce
// qu'en font les trois traductions d'une écriture SCIM (lib/scim/mapper.ts).
// Les routes, jouées par leur vraie garde, sont dans
// app/scim/v2/texte-refuse.test.ts.

import { describe, expect, it } from "vitest";
import { hasUnstorableText, isStorableText } from "./storable";
import {
  ScimPatchError,
  applyScimPatch,
  scimToPrismaCreate,
  scimToPrismaReplace,
} from "./mapper";

const NUL = "\u0000";
const HAUTE = "\ud800"; // une demi-paire haute, sans sa basse
const BASSE = "\udc00"; // une demi-paire basse, sans sa haute
const EXT = "urn:humanix:scim:schemas:extension:User:1.0";

// Les textes que la base refuse, sous les trois places où on les rencontre.
const REFUSES: [string, string][] = [
  ["l'octet nul au milieu", `A${NUL}B`],
  ["l'octet nul à la fin", `A${NUL}`],
  ["l'octet nul au début", `${NUL}A`],
  ["l'octet nul seul", NUL],
  ["une demi-paire haute au milieu", `A${HAUTE}B`],
  ["une demi-paire haute à la fin", `A${HAUTE}`],
  ["une demi-paire haute seule", HAUTE],
  ["une demi-paire basse au milieu", `A${BASSE}B`],
  ["une demi-paire basse seule", BASSE],
  ["une paire à l'envers", `${BASSE}${HAUTE}`],
  ["deux demi-paires hautes", `${HAUTE}${HAUTE}`],
  ["une paire puis une demi-paire", `\u{1F600}${HAUTE}`],
];

// Ceux qu'elle range : tout le reste, caractères de commande compris.
const RANGES: [string, string][] = [
  ["un nom", "Camille Martin"],
  ["le texte vide", ""],
  ["une espace", " "],
  ["des accents", "Zoé Lefèvre-Ñuñez"],
  ["un émoji, paire complète", "A\u{1F600}B"],
  ["un émoji composé par jonction", "\u{1F9D1}\u200D\u{1F527}"],
  ["le premier caractère de commande après l'octet nul", "A\u0001B"],
  ["une tabulation et un saut de ligne", "A\tB\nC"],
  ["U+007F", "A\u007fB"],
  ["U+FFFD, le caractère de remplacement", "A\ufffdB"],
  ["U+FFFE et U+FFFF, des non-caractères", "A\ufffe\uffffB"],
  ["le dernier point de code", "\u{10FFFF}"],
  ["le texte « \\u0000 », six caractères", "\\u0000"],
  ["le texte « %00 »", "a%00b"],
  ["le chiffre zéro", "0"],
];

describe("ce que la base sait ranger", () => {
  it.each(REFUSES)("refuse %s", (_nom, texte) => {
    expect(isStorableText(texte)).toBe(false);
  });

  it.each(RANGES)("range %s", (_nom, texte) => {
    expect(isStorableText(texte)).toBe(true);
  });

  it("un seul caractère refusé suffit, où qu'il soit dans un long texte", () => {
    const long = "a".repeat(5_000);
    expect(isStorableText(long)).toBe(true);
    for (const place of [0, 1, 2_500, 4_999, 5_000]) {
      for (const intrus of [NUL, HAUTE, BASSE]) {
        const texte = long.slice(0, place) + intrus + long.slice(place);
        expect(
          isStorableText(texte),
          `${JSON.stringify(intrus)} en ${place}`,
        ).toBe(false);
      }
    }
  });

  it("une paire complète se range, ses deux moitiés séparées non", () => {
    const paire = "\u{1F600}";
    expect(paire).toHaveLength(2);
    expect(isStorableText(paire)).toBe(true);
    expect(isStorableText(paire[0])).toBe(false);
    expect(isStorableText(paire[1])).toBe(false);
    expect(isStorableText(`${paire[0]}x${paire[1]}`)).toBe(false);
  });
});

describe("les champs d'une écriture", () => {
  it("rien à refuser dans une écriture ordinaire", () => {
    expect(
      hasUnstorableText({
        email: "camille.martin@entreprise.example",
        name: "Camille Martin",
        role: "LEARNER",
        service: null,
        isActive: true,
      }),
    ).toBe(false);
    expect(hasUnstorableText({})).toBe(false);
  });

  it.each(REFUSES)("voit %s dans n'importe quel champ", (_nom, texte) => {
    for (const champ of [
      "email",
      "name",
      "service",
      "role",
      "un champ à venir",
    ]) {
      expect(
        hasUnstorableText({ email: "a@entreprise.example", [champ]: texte }),
      ).toBe(true);
    }
  });

  it("ne regarde que les textes", () => {
    expect(
      hasUnstorableText({
        a: null,
        b: undefined,
        c: true,
        d: false,
        e: 0,
        f: 42,
      }),
    ).toBe(false);
  });

  it("le nom du champ ne compte pas, seule sa valeur part en base", () => {
    expect(hasUnstorableText({ [`a${NUL}b`]: "x" })).toBe(false);
  });
});

// Chaque attribut qu'une création ou un remplacement range en base, avec la
// charge qui y place un texte donné.
const ADRESSE = "camille.martin@entreprise.example";
const RANGES_PAR_UNE_CREATION: [
  string,
  (texte: string) => Record<string, unknown>,
][] = [
  ["userName", (t) => ({ userName: `${t}@entreprise.example` })],
  [
    "emails[].value, adresse principale",
    (t) => ({
      userName: ADRESSE,
      emails: [{ value: `${t}@entreprise.example`, primary: true }],
    }),
  ],
  [
    "emails[].value, première adresse",
    (t) => ({
      userName: ADRESSE,
      emails: [{ value: `${t}@entreprise.example` }],
    }),
  ],
  ["displayName", (t) => ({ userName: ADRESSE, displayName: t })],
  ["name.formatted", (t) => ({ userName: ADRESSE, name: { formatted: t } })],
  [
    "name.givenName",
    (t) => ({
      userName: ADRESSE,
      name: { givenName: t, familyName: "Martin" },
    }),
  ],
  [
    "name.familyName",
    (t) => ({
      userName: ADRESSE,
      name: { givenName: "Camille", familyName: t },
    }),
  ],
  [
    "le service de l'extension",
    (t) => ({ userName: ADRESSE, [EXT]: { service: t } }),
  ],
];

describe("une création ou un remplacement", () => {
  for (const [attribut, charge] of RANGES_PAR_UNE_CREATION) {
    it.each(REFUSES)(`${attribut} : refuse %s`, (_nom, texte) => {
      expect(scimToPrismaCreate(charge(texte))).toBeNull();
      expect(scimToPrismaReplace(charge(texte))).toBeNull();
    });

    it(`${attribut} : un texte ordinaire passe`, () => {
      expect(scimToPrismaCreate(charge("Camille"))).not.toBeNull();
      expect(scimToPrismaReplace(charge("Camille"))).not.toBeNull();
    });
  }

  it("ce qui n'est pas rangé en base n'est pas jugé", () => {
    // Un rôle inconnu retombe sur le plus faible, `active` se lit vrai ou
    // faux, et les attributs que le produit ne lit pas sont ignorés : aucun
    // de ces textes ne part vers la base.
    for (const texte of [`A${NUL}B`, `A${HAUTE}B`]) {
      const lue = scimToPrismaCreate({
        schemas: [texte],
        userName: ADRESSE,
        externalId: texte,
        title: texte,
        active: `true${texte}`,
        [texte]: "x",
        [EXT]: { role: `ADMIN${texte}` },
      });
      expect(lue).toEqual({
        email: ADRESSE,
        name: null,
        role: "LEARNER",
        service: null,
        isActive: true,
      });
    }
  });

  it("une adresse principale que la base ne range pas refuse la charge, même si userName se range", () => {
    expect(
      scimToPrismaCreate({
        userName: ADRESSE,
        emails: [
          { value: "autre@entreprise.example" },
          { value: `a${NUL}b@entreprise.example`, primary: true },
        ],
      }),
    ).toBeNull();
  });

  it("une adresse secondaire que la base ne range pas n'est pas lue : elle ne refuse rien", () => {
    expect(
      scimToPrismaCreate({
        userName: ADRESSE,
        emails: [
          { value: "principale@entreprise.example", primary: true },
          { value: `a${NUL}b@entreprise.example` },
        ],
      }),
    ).toMatchObject({ email: "principale@entreprise.example" });
  });

  it("un nom d'affichage l'emporte sur un name que la base ne range pas, et qui n'est pas lu", () => {
    expect(
      scimToPrismaCreate({
        userName: ADRESSE,
        displayName: "Camille Martin",
        name: { formatted: `A${NUL}B`, givenName: HAUTE },
      }),
    ).toMatchObject({ name: "Camille Martin" });
  });
});

const COMPTE = {
  id: "camille",
  email: ADRESSE,
  name: "Camille Martin",
  role: "ADMIN",
  service: "Achats",
  isActive: true,
  createdAt: new Date(Date.UTC(2026, 0, 5)),
  updatedAt: new Date(Date.UTC(2026, 0, 5)),
};

// Chaque écriture d'un PATCH qui range un texte en base.
const RANGES_PAR_UN_PATCH: [string, (texte: string) => unknown][] = [
  [
    "replace userName",
    (t) => ({
      op: "replace",
      path: "userName",
      value: `${t}@entreprise.example`,
    }),
  ],
  [
    "add userName",
    (t) => ({ op: "add", path: "userName", value: `${t}@entreprise.example` }),
  ],
  [
    "replace displayName",
    (t) => ({ op: "replace", path: "displayName", value: t }),
  ],
  ["add displayName", (t) => ({ op: "Add", path: "DisplayName", value: t })],
  [
    "replace service",
    (t) => ({ op: "replace", path: `${EXT}:service`, value: t }),
  ],
  [
    "sans chemin, userName",
    (t) => ({ op: "replace", value: { userName: `${t}@entreprise.example` } }),
  ],
  [
    "sans chemin, displayName",
    (t) => ({ op: "replace", value: { displayName: t } }),
  ],
  [
    "sans chemin, service",
    (t) => ({ op: "replace", value: { [EXT]: { service: t } } }),
  ],
];

function refusDe(appel: () => unknown): ScimPatchError {
  try {
    appel();
  } catch (e) {
    if (e instanceof ScimPatchError) return e;
    throw e;
  }
  throw new Error("aucun refus");
}

describe("une modification (PATCH)", () => {
  for (const [ecriture, operation] of RANGES_PAR_UN_PATCH) {
    it.each(REFUSES)(`${ecriture} : refuse %s`, (_nom, texte) => {
      const refus = refusDe(() => applyScimPatch(COMPTE, [operation(texte)]));
      expect(refus.scimType).toBe("invalidValue");
      expect(refus.message).toBe(
        "A value contains a null character or an unpaired surrogate",
      );
    });

    it(`${ecriture} : un texte ordinaire passe`, () => {
      expect(
        Object.keys(applyScimPatch(COMPTE, [operation("camille")])),
      ).toHaveLength(1);
    });
  }

  it("un seul texte refusé refuse tout le lot, où qu'il soit parmi les opérations", () => {
    const bonnes = [
      { op: "replace", path: "active", value: false },
      { op: "replace", path: `${EXT}:role`, value: "MANAGER" },
    ];
    const mauvaise = { op: "replace", path: "displayName", value: `A${NUL}B` };
    for (const lot of [
      [mauvaise, ...bonnes],
      [bonnes[0], mauvaise, bonnes[1]],
      [...bonnes, mauvaise],
    ]) {
      expect(() => applyScimPatch(COMPTE, lot)).toThrow(ScimPatchError);
    }
    // Sans elle, les deux autres s'appliquent.
    expect(applyScimPatch(COMPTE, bonnes)).toEqual({
      isActive: false,
      role: "MANAGER",
    });
  });

  it("un texte refusé puis remplacé dans le même lot ne refuse rien : seul le dernier part", () => {
    expect(
      applyScimPatch(COMPTE, [
        { op: "replace", path: "displayName", value: `A${NUL}B` },
        { op: "replace", path: "displayName", value: "Camille M." },
      ]),
    ).toEqual({ name: "Camille M." });
  });

  it("ce qui n'est pas rangé en base n'est pas jugé", () => {
    for (const texte of [`A${NUL}B`, `A${HAUTE}B`]) {
      // Un chemin que le produit ne lit pas, un rôle inconnu.
      expect(
        applyScimPatch(COMPTE, [
          { op: "replace", path: "name.givenName", value: texte },
          { op: "replace", path: `displayName${texte}`, value: "X" },
          { op: "replace", path: `${EXT}:role`, value: `ADMIN${texte}` },
          { op: "replace", value: { title: texte, externalId: texte } },
        ]),
      ).toEqual({ role: "LEARNER" });
    }
  });

  it("les refus d'avant restent ceux d'avant", () => {
    expect(
      refusDe(() =>
        applyScimPatch(COMPTE, [
          { op: "replace", path: "active", value: `false${NUL}` },
        ]),
      ).message,
    ).toBe('Attribute "active" expects true or false');
    expect(
      refusDe(() =>
        applyScimPatch(COMPTE, [
          { op: `replace${NUL}`, path: "displayName", value: "X" },
        ]),
      ).scimType,
    ).toBe("invalidSyntax");
  });
});
