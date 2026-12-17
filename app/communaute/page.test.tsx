// SPDX-License-Identifier: AGPL-3.0-or-later
// La page annonce la version majeure de Next.js a qui veut contribuer au
// code. Elle en etait restee a la 14 alors que le produit tournait sur
// la 16 : ce test la compare a package.json.
// Elle promettait aussi une reponse sous 3 jours ici et sous 7 jours la :
// le delai doit etre partout celui de CONTRIBUTING.md.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CommunautePage from "@/app/communaute/page";

const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const { dependencies } = JSON.parse(lire("package.json")) as {
  dependencies: Record<string, string>;
};

describe("/communaute", () => {
  it("cite la version majeure de Next.js installee", () => {
    const installee = dependencies.next.match(/\d+/)?.[0];
    const citees = [
      ...renderToStaticMarkup(CommunautePage()).matchAll(/Next\.js (\d+)/g),
    ].map((m) => m[1]);

    expect(citees).toEqual([installee]);
  });

  it("promet partout le delai de reponse de CONTRIBUTING.md", () => {
    const promis = lire("CONTRIBUTING.md").match(
      /Premier retour sous \*\*(\d+) jours ouvrés/,
    )?.[1];
    const cites = [
      ...renderToStaticMarkup(CommunautePage()).matchAll(/sous (\d+) jours/g),
    ].map((m) => m[1]);

    expect(promis).toBeDefined();
    expect(cites).toEqual([promis, promis]);
  });
});
