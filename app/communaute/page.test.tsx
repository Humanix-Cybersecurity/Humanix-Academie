// SPDX-License-Identifier: AGPL-3.0-or-later
// La page annonce la version majeure de Next.js a qui veut contribuer au
// code. Elle en etait restee a la 14 alors que le produit tournait sur
// la 16 : ce test la compare a package.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CommunautePage from "@/app/communaute/page";

const { dependencies } = JSON.parse(
  readFileSync(join(process.cwd(), "package.json"), "utf8"),
) as { dependencies: Record<string, string> };

describe("/communaute", () => {
  it("cite la version majeure de Next.js installee", () => {
    const installee = dependencies.next.match(/\d+/)?.[0];
    const citees = [
      ...renderToStaticMarkup(CommunautePage()).matchAll(/Next\.js (\d+)/g),
    ].map((m) => m[1]);

    expect(citees).toEqual([installee]);
  });
});
