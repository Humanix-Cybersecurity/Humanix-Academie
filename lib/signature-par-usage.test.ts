// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHmac, hkdfSync } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  USAGES_SIGNATURE,
  lirePourUsage,
  signerPourUsage,
  type UsageSignature,
} from "./signature-par-usage";

const SECRET = "secret-de-test-au-moins-seize-caracteres";
let secretAvant: string | undefined;

beforeAll(() => {
  secretAvant = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = SECRET;
});

afterAll(() => {
  if (secretAvant === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = secretAvant;
});

type Preuve = { userId: string; expiresAt: number };

function dansUneHeure(): number {
  return Date.now() + 60 * 60 * 1000;
}

/** La forme d'avant : charge base64url signee directement avec AUTH_SECRET. */
function signerALAncienne(charge: Record<string, unknown>): string {
  const b64 = Buffer.from(JSON.stringify(charge), "utf-8").toString(
    "base64url",
  );
  const mac = createHmac("sha256", Buffer.from(SECRET, "utf-8"))
    .update(b64)
    .digest("base64url");
  return `${b64}.${mac}`;
}

describe("signature par usage", () => {
  it("une preuve se relit pour l'usage qui l'a emise", () => {
    for (const usage of USAGES_SIGNATURE) {
      const preuve = signerPourUsage<Preuve>(usage, {
        userId: "u1",
        expiresAt: dansUneHeure(),
      });
      expect(lirePourUsage<Preuve>(usage, preuve)?.userId).toBe("u1");
    }
  });

  it("une preuve n'est acceptee pour aucun autre usage", () => {
    // Toutes les paires : c'est la propriete que le module existe pour tenir.
    for (const emis of USAGES_SIGNATURE) {
      const preuve = signerPourUsage<Preuve>(emis, {
        userId: "u1",
        expiresAt: dansUneHeure(),
      });
      for (const attendu of USAGES_SIGNATURE) {
        if (attendu === emis) continue;
        expect(
          lirePourUsage<Preuve>(attendu, preuve),
          `${emis} relue comme ${attendu}`,
        ).toBeNull();
      }
    }
  });

  it("refuse une preuve signee directement avec AUTH_SECRET", () => {
    // Les preuves emises avant la separation des usages ne valent plus rien,
    // meme si leur charge annonce le bon usage.
    for (const usage of USAGES_SIGNATURE) {
      const sansUsage = signerALAncienne({
        userId: "u1",
        expiresAt: dansUneHeure(),
      });
      const avecUsage = signerALAncienne({
        userId: "u1",
        expiresAt: dansUneHeure(),
        usage,
      });
      expect(lirePourUsage<Preuve>(usage, sansUsage)).toBeNull();
      expect(lirePourUsage<Preuve>(usage, avecUsage)).toBeNull();
    }
  });

  it("l'usage ecrit dans la charge ne peut pas etre impose par l'appelant", () => {
    // Une enveloppe qui pretend a un autre usage est signee pour le sien.
    const usage: UsageSignature = "webauthn-connexion";
    const preuve = signerPourUsage(usage, {
      userId: "u1",
      expiresAt: dansUneHeure(),
      usage: "webauthn-preuve",
    } as Preuve);
    expect(lirePourUsage<Preuve>("webauthn-preuve", preuve)).toBeNull();
    expect(lirePourUsage<Preuve>(usage, preuve)?.userId).toBe("u1");
  });

  it("refuse une preuve expiree", () => {
    const maintenant = Date.now();
    const preuve = signerPourUsage<Preuve>("second-facteur", {
      userId: "u1",
      expiresAt: maintenant - 1,
    });
    expect(
      lirePourUsage<Preuve>("second-facteur", preuve, maintenant),
    ).toBeNull();
  });

  it("refuse une preuve sans date d'expiration", () => {
    const preuve = signerPourUsage("second-facteur", {
      userId: "u1",
    } as unknown as Preuve);
    expect(lirePourUsage<Preuve>("second-facteur", preuve)).toBeNull();
  });

  it("refuse une preuve absente ou mal formee", () => {
    for (const valeur of [undefined, null, "", "abc", "a.b.c", ".", "a."]) {
      expect(lirePourUsage<Preuve>("second-facteur", valeur)).toBeNull();
    }
  });

  it("refuse une charge modifiee et une signature d'emprunt", () => {
    const vraie = signerPourUsage<Preuve>("second-facteur", {
      userId: "u1",
      expiresAt: dansUneHeure(),
    });
    const autre = signerPourUsage<Preuve>("second-facteur", {
      userId: "u2",
      expiresAt: dansUneHeure(),
    });
    const [charge] = vraie.split(".");
    const [, signatureAutre] = autre.split(".");
    expect(
      lirePourUsage<Preuve>("second-facteur", `${charge}.${signatureAutre}`),
    ).toBeNull();
    expect(
      lirePourUsage<Preuve>(
        "second-facteur",
        `${charge}.${Buffer.from("faux").toString("base64url")}`,
      ),
    ).toBeNull();
  });

  it("refuse une charge bien signee qui n'est pas une enveloppe", () => {
    // Signee ici avec la cle de l'usage, pour atteindre la lecture de la
    // charge : la signature seule ne suffit pas, la forme compte aussi.
    // Le libelle est celui du module : le changer invalide les preuves en
    // cours, ce test le rappelle.
    const cle = Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(SECRET, "utf-8"),
        Buffer.alloc(0),
        Buffer.from("humanix-preuve-signee:second-facteur:v1", "utf-8"),
        32,
      ),
    );
    const signerBrut = (brut: string): string => {
      const charge = Buffer.from(brut, "utf-8").toString("base64url");
      const mac = createHmac("sha256", cle).update(charge).digest("base64url");
      return `${charge}.${mac}`;
    };
    const valide = JSON.stringify({
      userId: "u1",
      expiresAt: dansUneHeure(),
      usage: "second-facteur",
    });
    // Temoin : la meme fabrication, avec une enveloppe correcte, est lue.
    expect(
      lirePourUsage<Preuve>("second-facteur", signerBrut(valide))?.userId,
    ).toBe("u1");
    const sansUsage = JSON.stringify({
      userId: "u1",
      expiresAt: dansUneHeure(),
    });
    for (const brut of ["null", "42", '"texte"', "pas du json", sansUsage]) {
      expect(
        lirePourUsage<Preuve>("second-facteur", signerBrut(brut)),
        brut,
      ).toBeNull();
    }
  });

  it("change de cle quand AUTH_SECRET change", () => {
    const preuve = signerPourUsage<Preuve>("second-facteur", {
      userId: "u1",
      expiresAt: dansUneHeure(),
    });
    process.env.AUTH_SECRET = "un-autre-secret-de-test-assez-long";
    try {
      expect(lirePourUsage<Preuve>("second-facteur", preuve)).toBeNull();
    } finally {
      process.env.AUTH_SECRET = SECRET;
    }
  });

  it("refuse de signer sans AUTH_SECRET", () => {
    delete process.env.AUTH_SECRET;
    try {
      expect(() =>
        signerPourUsage<Preuve>("second-facteur", {
          userId: "u1",
          expiresAt: dansUneHeure(),
        }),
      ).toThrow("AUTH_SECRET");
    } finally {
      process.env.AUTH_SECRET = SECRET;
    }
  });
});
