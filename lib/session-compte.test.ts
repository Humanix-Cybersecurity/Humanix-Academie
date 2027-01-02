// SPDX-License-Identifier: AGPL-3.0-or-later
// Une session vaut pour l'adresse et l'espace où elle a été ouverte.

import { describe, expect, it } from "vitest";
import { sessionSuitLeCompte } from "@/lib/session-compte";

const compte = { tenantId: "t1", email: "camille@entreprise.example" };
const jeton = {
  uid: "u1",
  tenantId: "t1",
  email: "camille@entreprise.example",
};

describe("sessionSuitLeCompte", () => {
  it("suit le compte resté à la même adresse dans le même espace", () => {
    expect(sessionSuitLeCompte(jeton, compte)).toBe(true);
  });

  it("ne suit pas le compte passé à un autre espace", () => {
    expect(sessionSuitLeCompte(jeton, { ...compte, tenantId: "t2" })).toBe(
      false,
    );
  });

  it("ne suit pas le compte passé à une autre adresse", () => {
    expect(
      sessionSuitLeCompte(jeton, {
        ...compte,
        email: "c.martin@entreprise.example",
      }),
    ).toBe(false);
  });

  it("ne suit pas un compte revenu à son espace sous une autre adresse", () => {
    // Les deux se comparent : l'un ne rattrape pas l'autre.
    expect(
      sessionSuitLeCompte(
        { ...jeton, tenantId: "t1" },
        { tenantId: "t1", email: "autre@entreprise.example" },
      ),
    ).toBe(false);
  });

  it.each([
    ["autre casse", "Camille@Entreprise.EXAMPLE"],
    ["espaces autour", "  camille@entreprise.example "],
  ])("la même adresse écrite autrement (%s) reste la même", (_cas, email) => {
    expect(sessionSuitLeCompte(jeton, { ...compte, email })).toBe(true);
    expect(sessionSuitLeCompte({ ...jeton, email }, compte)).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ["sans espace", { email: jeton.email }],
    ["avec un espace vide", { tenantId: "", email: jeton.email }],
    [
      "avec un espace qui n'est pas un texte",
      { tenantId: 1, email: jeton.email },
    ],
    ["sans adresse", { tenantId: "t1" }],
    ["avec une adresse vide", { tenantId: "t1", email: "  " }],
    ["avec une adresse nulle", { tenantId: "t1", email: null }],
    ["avec une adresse qui n'est pas un texte", { tenantId: "t1", email: 42 }],
  ])("ne suit rien pour un jeton %s", (_cas, incomplet) => {
    expect(sessionSuitLeCompte(incomplet, compte)).toBe(false);
  });

  it("une adresse vide en base ne vaut pas une adresse vide dans le jeton", () => {
    expect(
      sessionSuitLeCompte(
        { tenantId: "t1", email: "" },
        { tenantId: "t1", email: "" },
      ),
    ).toBe(false);
  });
});
