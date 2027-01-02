// SPDX-License-Identifier: AGPL-3.0-or-later
// La correspondance publique (/integrations/ciso-assistant). Un controle sans
// aucune donnee Humanix y montrait une case vide et le badge « Documentaire » :
// le visiteur lisait qu'une piece existait. La console et l'export, eux, le
// rendent « non evalue ».
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LigneControle } from "@/components/CisoAssistantBridge";
import { FRAMEWORKS, SUPPORTED_FRAMEWORKS } from "@/lib/mapping-grc";

const texte = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const ligne = (c: Parameters<typeof LigneControle>[0]["controle"]) =>
  texte(
    renderToStaticMarkup(
      <table>
        <tbody>
          <LigneControle controle={c} />
        </tbody>
      </table>,
    ),
  );

const tous = SUPPORTED_FRAMEWORKS.flatMap((ref) =>
  FRAMEWORKS[ref].controls.map((c) => ({ cle: `${ref} ${c.ref}`, c })),
);
const sansDonnee = tous.filter(({ c }) => c.artifacts.length === 0);

describe("LigneControle", () => {
  it.each(sansDonnee)("$cle : non évalué, et la note dit pourquoi", ({ c }) => {
    const lu = ligne(c);
    expect(c.scopeNote).toBeTruthy();
    expect(lu).toContain(c.scopeNote);
    expect(lu).toContain("Non évalué");
    expect(lu).not.toMatch(/Documentaire|Cœur/);
  });

  it("les autres citent leurs pièces, sans se dire non évalués", () => {
    expect(sansDonnee.length).toBeGreaterThan(0);
    for (const { cle, c } of tous) {
      if (c.artifacts.length === 0) continue;
      const lu = ligne(c);
      for (const a of c.artifacts) expect(lu, cle).toContain(a.label);
      expect(lu, cle).toMatch(/Documentaire|Cœur/);
      expect(lu, cle).not.toContain("Non évalué");
    }
  });
});
