// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le lien de desabonnement de la lettre des anecdotes.
//
// La route renvoie vers une page de la meme instance : elle n'a pas a
// connaitre son adresse. Elle la lisait pourtant, pour servir de base a
// `new URL()`, par `process.env.NEXT_PUBLIC_APP_URL ?? "http://..."`. Dans
// une image construite avec la variable vide, la base valait "" et
// `new URL()` levait : la personne etait bien desabonnee, puis recevait une
// erreur 500 a la place de la page de confirmation.

import { afterEach, describe, expect, it, vi } from "vitest";

class Redirection extends Error {
  constructor(readonly vers: string) {
    super(`redirection vers ${vers}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (vers: string) => {
    throw new Redirection(vers);
  },
}));

const unsubscribeByToken = vi.fn();
vi.mock("@/lib/anecdotes/subscriptions", () => ({
  unsubscribeByToken: (jeton: string) => unsubscribeByToken(jeton),
}));

import { GET } from "./route";

const AVANT = process.env.NEXT_PUBLIC_APP_URL;

async function destination(): Promise<string> {
  try {
    await GET(
      new Request(
        "https://academie.entreprise.example/api/anecdotes/unsubscribe/jeton",
      ),
      { params: Promise.resolve({ token: "jeton" }) },
    );
  } catch (e) {
    if (e instanceof Redirection) return e.vers;
    throw e;
  }
  throw new Error("la route n'a pas redirige");
}

describe("GET /api/anecdotes/unsubscribe/[token]", () => {
  afterEach(() => {
    if (AVANT === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = AVANT;
    unsubscribeByToken.mockReset();
  });

  it.each([
    ["absente", undefined],
    ["vide, comme dans l'image publiee", ""],
    ["reglee", "https://academie.entreprise.example"],
  ])(
    "desabonne puis renvoie vers la page de confirmation, variable %s",
    async (_cas, valeur) => {
      if (valeur === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = valeur;
      unsubscribeByToken.mockResolvedValue({
        ok: true,
        email: "a.b+c@entreprise.example",
      });

      expect(await destination()).toBe(
        "/anecdotes/unsubscribed?email=a.b%2Bc%40entreprise.example",
      );
      expect(unsubscribeByToken).toHaveBeenCalledWith("jeton");
    },
  );

  it("renvoie vers la meme page, en erreur, sur un jeton inconnu", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "";
    unsubscribeByToken.mockResolvedValue({ ok: false });

    expect(await destination()).toBe("/anecdotes/unsubscribed?error=invalid");
  });
});
