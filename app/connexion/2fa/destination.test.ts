// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La page de l'etape du second facteur ne suit et ne transmet qu'une
// destination nettoyee (nettoyerNext, lib/mfa/step-up.ts) : une adresse de ce
// site, jamais le tunnel de connexion. Ses trois sorties sont tenues ici : le
// renvoi d'une session qui n'a rien a prouver, celui d'une session dont la
// preuve est deja la, et la destination remise a l'ecran de saisie du code.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  class Renvoi extends Error {
    vers: string;
    constructor(vers: string) {
      super(`renvoi vers ${vers}`);
      this.vers = vers;
    }
  }
  return {
    Renvoi,
    etat: {
      session: null as unknown,
      preuve: undefined as string | undefined,
      compte: null as unknown,
    },
  };
});

vi.mock("next/navigation", () => ({
  redirect: (vers: string) => {
    throw new h.Renvoi(vers);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nom: string) =>
      nom === "mfa_fresh" && h.etat.preuve
        ? { value: h.etat.preuve }
        : undefined,
  }),
}));
// La page lit la session par l'un de ces deux lecteurs de lib/auth.ts.
vi.mock("@/lib/auth", () => {
  const lire = async () => h.etat.session;
  return { auth: lire, sessionAvantSecondFacteur: lire };
});
vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: async () => h.etat.compte } },
}));
vi.mock("./StepUpClient", () => ({ default: () => null }));

import StepUpPage from "./page";
import { signMfaFresh } from "@/lib/mfa/step-up";

type Sortie = { renvoi: string } | { ecran: string };

/** Ouvre la page avec une destination : ou elle renvoie, ou ce qu'elle remet a l'ecran. */
async function ouvrir(next?: string | string[]): Promise<Sortie> {
  try {
    const rendu = await StepUpPage({
      searchParams: Promise.resolve(next === undefined ? {} : { next }),
    });
    return { ecran: (rendu as { props: { next: string } }).props.next };
  } catch (e) {
    if (e instanceof h.Renvoi) return { renvoi: e.vers };
    throw e;
  }
}

const DE_CE_SITE = "/apprendre/phishing?episode=2";

// Des destinations qui ne sont pas des adresses de ce site, ou qui ramenent
// dans le tunnel de connexion.
const REFUSEES = [
  "https://autre.example/",
  "//autre.example",
  "/\\autre.example",
  "/\\/autre.example",
  "/\t/autre.example",
  "/.//autre.example",
  "/apprendre/%2e%2e//autre.example",
  "javascript:alert(1)",
  "/connexion/2fa",
  "/./connexion/2fa",
];

const EN_ATTENTE = { user: { id: "u1", mfaPending: true } };

describe("la destination de l'etape du second facteur", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET = "secret-de-test-au-moins-seize-caracteres";
  });
  beforeEach(() => {
    h.etat.session = null;
    h.etat.preuve = undefined;
    h.etat.compte = {
      email: "personne@entreprise.example",
      mfaEnabled: true,
      mfaForced: false,
      mfaBackupCodesHash: null,
    };
  });

  it("sans session : la page de connexion, quelle que soit la destination", async () => {
    expect(await ouvrir(DE_CE_SITE)).toEqual({ renvoi: "/connexion" });
    expect(await ouvrir("/\\autre.example")).toEqual({ renvoi: "/connexion" });
  });

  describe("une session qui n'a rien a prouver", () => {
    beforeEach(() => {
      h.etat.session = { user: { id: "u1", mfaPending: false } };
    });

    it("repart vers la destination de ce site", async () => {
      expect(await ouvrir(DE_CE_SITE)).toEqual({ renvoi: DE_CE_SITE });
    });
    it("sans destination : la page d'orientation", async () => {
      expect(await ouvrir()).toEqual({ renvoi: "/post-login" });
    });
    it.each(REFUSEES)(
      "ne repart que vers une adresse de ce site : %j",
      async (valeur) => {
        expect(await ouvrir(valeur)).toEqual({ renvoi: "/post-login" });
      },
    );
    it("d'un parametre repete, seule la premiere valeur est lue, et nettoyee", async () => {
      expect(await ouvrir(["/\\autre.example", DE_CE_SITE])).toEqual({
        renvoi: "/post-login",
      });
      expect(await ouvrir([DE_CE_SITE, "/\\autre.example"])).toEqual({
        renvoi: DE_CE_SITE,
      });
    });
  });

  describe("une session en attente dont la preuve est deja la", () => {
    beforeEach(() => {
      h.etat.session = EN_ATTENTE;
      h.etat.preuve = signMfaFresh("u1");
    });

    it("repart vers la destination de ce site", async () => {
      expect(await ouvrir(DE_CE_SITE)).toEqual({ renvoi: DE_CE_SITE });
    });
    it.each(REFUSEES)(
      "ne repart que vers une adresse de ce site : %j",
      async (valeur) => {
        expect(await ouvrir(valeur)).toEqual({ renvoi: "/post-login" });
      },
    );
  });

  describe("une session en attente, code a saisir", () => {
    beforeEach(() => {
      h.etat.session = EN_ATTENTE;
    });

    it("l'ecran recoit la destination de ce site", async () => {
      expect(await ouvrir(DE_CE_SITE)).toEqual({ ecran: DE_CE_SITE });
    });
    it("sans destination : la page d'orientation", async () => {
      expect(await ouvrir()).toEqual({ ecran: "/post-login" });
    });
    it.each(REFUSEES)(
      "l'ecran ne recoit qu'une adresse de ce site : %j",
      async (valeur) => {
        expect(await ouvrir(valeur)).toEqual({ ecran: "/post-login" });
      },
    );
    it("la preuve d'un autre compte ne fait pas repartir", async () => {
      h.etat.preuve = signMfaFresh("u2");
      expect(await ouvrir(DE_CE_SITE)).toEqual({ ecran: DE_CE_SITE });
    });
  });
});
