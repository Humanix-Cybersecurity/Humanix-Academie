// SPDX-License-Identifier: AGPL-3.0-or-later
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: (p: {
      href: string;
      className?: string;
      children?: React.ReactNode;
    }) =>
      React.createElement(
        "a",
        { href: p.href, className: p.className },
        p.children,
      ),
  };
});
vi.mock("@/components/HexBackdrop", async () => {
  const React = await import("react");
  return {
    default: (p: { children?: React.ReactNode }) =>
      React.createElement("div", null, p.children),
  };
});

import CommunautePage from "@/app/communaute/page";
import { MISSIONS, MISSION_DU_MOMENT } from "@/lib/missions/catalogue";
import {
  ADRESSE_PROPOSITION,
  LICENCE_SCENARIO,
  OBJET_PROPOSITION,
  TRAME_PROPOSITION,
  lienProposition,
} from "./proposition";

describe("le lien « Proposer un scénario par email »", () => {
  const lien = lienProposition();
  const url = new URL(lien);

  it("est un mailto vers l'equipe, rien d'autre", () => {
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe(ADRESSE_PROPOSITION);
    expect([...url.searchParams.keys()].sort()).toEqual(["body", "subject"]);
  });

  it("porte l'objet et la trame, lisibles une fois decodes", () => {
    expect(url.searchParams.get("subject")).toBe(OBJET_PROPOSITION);
    expect(url.searchParams.get("body")).toBe(TRAME_PROPOSITION);
    // Encodage strict : ni espace, ni saut de ligne, ni accent brut.
    expect(lien).toMatch(/^[\x21-\x7e]+$/);
    expect(lien).not.toMatch(/['()]/);
    expect(lien.length).toBeLessThan(2000);
  });

  it("demande ce qu'il faut pour ecrire un cas, le credit et la licence", () => {
    for (const attendu of [
      "La situation",
      "Le message",
      "Trois décisions plausibles",
      "Les trois gestes",
      "Comment veux-tu que l'on te crédite",
      `sous licence ${LICENCE_SCENARIO}`,
    ]) {
      expect(TRAME_PROPOSITION).toContain(attendu);
    }
    expect(TRAME_PROPOSITION).toContain("sans vrai nom ni vraie adresse");
  });
});

describe("chaque cas publie est credite", () => {
  it.each(MISSIONS.map((m) => [m.slug, m] as const))("%s", (_s, mission) => {
    expect(mission.auteur.trim().length).toBeGreaterThan(2);
  });
});

describe("la section de /communaute", () => {
  const html = renderToStaticMarkup(CommunautePage());
  const section = html.slice(
    html.indexOf('aria-labelledby="proposer-title"'),
    html.indexOf('aria-labelledby="canaux-title"'),
  );
  const texte = section
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

  it("montre d'abord un scenario public, credite, puis le bouton", () => {
    const scenario = section.indexOf(`href="/jouer/${MISSION_DU_MOMENT.slug}"`);
    const bouton = section.indexOf('href="mailto:');
    expect(scenario).toBeGreaterThan(0);
    expect(bouton).toBeGreaterThan(scenario);
    expect(texte).toContain(MISSION_DU_MOMENT.titre);
    expect(texte).toContain(`Écrit par ${MISSION_DU_MOMENT.auteur}`);
  });

  it("le bouton dit que c'est un email et mene au mailto", () => {
    expect(texte).toContain("Proposer un scénario par email");
    expect(section).toContain(
      `href="${lienProposition().replace(/&/g, "&amp;")}"`,
    );
  });

  it("ne promet ni depot en ligne ni publication automatique", () => {
    expect(texte).toContain("rien n'est envoyé depuis cette page");
    expect(texte).toContain("rien n'est publié automatiquement");
    expect(texte).toContain(`sous licence ${LICENCE_SCENARIO}`);
    expect(section).not.toMatch(/<form|<input|<textarea/);
  });
});
