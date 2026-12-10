// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PieceText, { pieceState } from "./PieceText";
import type { Piece, PieceZone } from "@/lib/investigations/pieces";

const piece = (over: Partial<Piece>): Piece => ({
  id: "body:0",
  text: "sous 2 heures",
  clickable: true,
  flagIds: [],
  distractorIds: [],
  ...over,
});

describe("pieceState", () => {
  const indice = piece({ flagIds: ["urgence"] });
  const faux = piece({ distractorIds: ["heure"] });
  const anodin = piece({});

  it("ne distingue rien pendant l'enquête", () => {
    for (const p of [indice, faux, anodin]) {
      expect(pieceState(p, new Set(), false)).toBe("idle");
      expect(pieceState(p, new Set([p.id]), false)).toBe("marked");
    }
  });

  it("révèle chaque cas au débrief", () => {
    const marque = new Set(["body:0"]);
    expect(pieceState(indice, marque, true)).toBe("found");
    expect(pieceState(faux, marque, true)).toBe("false-positive");
    expect(pieceState(anodin, marque, true)).toBe("neutral");
    expect(pieceState(indice, new Set(), true)).toBe("missed");
    expect(pieceState(faux, new Set(), true)).toBe("idle");
  });

  it("ne compte pas manqué un signal trouvé à un autre endroit", () => {
    expect(pieceState(indice, new Set(), true, new Set(["urgence"]))).toBe(
      "found",
    );
  });
});

describe("PieceText", () => {
  const zone: PieceZone = {
    key: "body",
    zone: "body",
    pieces: [
      piece({ id: "body:0", text: "Bonjour," }),
      piece({ id: "body:1", text: "\n\n", clickable: false }),
      piece({ id: "body:2", text: "sous 2 heures", flagIds: ["urgence"] }),
      piece({
        id: "body:3",
        text: "Cordialement",
        distractorIds: ["politesse"],
      }),
    ],
  };
  const jeu = {
    marked: new Set<string>(),
    reveal: false,
    onToggle: () => {},
  };

  it("donne le même balisage à un indice, un faux positif et un passage anodin", () => {
    const html = renderToStaticMarkup(<PieceText zone={zone} {...jeu} />);
    const boutons = html.match(/<span role="button"[^>]*>/g) ?? [];
    expect(boutons).toHaveLength(3);
    const sansId = boutons.map((b) => b.replace(/data-piece="[^"]*"/, ""));
    expect(new Set(sansId).size).toBe(1);
    expect(html).not.toContain("urgence");
    expect(html).not.toContain("politesse");
  });

  it("rend chaque morceau accessible au clavier", () => {
    const html = renderToStaticMarkup(<PieceText zone={zone} {...jeu} />);
    expect(html.match(/tabindex="0"/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
  });

  it("nomme l'état de chaque morceau au débrief, pour un lecteur d'écran", () => {
    const html = renderToStaticMarkup(
      <PieceText
        zone={zone}
        marked={new Set(["body:0", "body:3"])}
        reveal
        onToggle={() => {}}
      />,
    );
    expect(html).toContain("(marqué sans raison)");
    expect(html).toContain("(indice manqué)");
    expect(html).toContain("(faux positif)");
    expect(html).not.toContain('role="button"');
  });
});
