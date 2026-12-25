// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le formulaire de creation d'une cle d'API propose 90 jours par defaut.
//
// La premiere option de la liste est « Sans expiration » : c'est elle que le
// navigateur choisirait si la liste ne declarait plus son choix par defaut.
// Ce test lit le HTML rendu : l'option 90 est la seule marquee. Que ce choix
// soit declare sur <select>, et non sur l'option, est tenu par
// components/option-selected.test.ts ; ce que le serveur fait de la valeur,
// par app/admin/api-keys/actions.test.ts.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ApiKeysManager from "@/components/ApiKeysManager";

// Hors de Next, les server actions sont remplacees par des coquilles.
vi.mock("@/app/admin/api-keys/actions", () => ({
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn(),
  deleteApiKey: vi.fn(),
}));

/** Les options de la liste `nom`, dans l'ordre : sa valeur, et si elle est choisie. */
function optionsDeLaListe(html: string, nom: string): [string, boolean][] {
  const liste = new RegExp(
    `<select[^>]*\\sname="${nom}"[^>]*>(.*?)</select>`,
    "s",
  ).exec(html);
  if (!liste) throw new Error(`liste ${nom} absente du rendu`);
  return [...liste[1].matchAll(/<option([^>]*)>/g)].map((option) => [
    /\svalue="([^"]*)"/.exec(option[1])?.[1] ?? "",
    /\sselected(="")?(\s|$)/.test(option[1]),
  ]);
}

describe("ApiKeysManager : la duree de vie proposee", () => {
  it("90 jours par defaut, et « Sans expiration » reste un choix a faire", () => {
    const html = renderToStaticMarkup(
      <ApiKeysManager canCreateScimKey keys={[]} />,
    );
    expect(optionsDeLaListe(html, "expiresInDays")).toEqual([
      ["0", false],
      ["30", false],
      ["90", true],
      ["365", false],
    ]);
  });
});
