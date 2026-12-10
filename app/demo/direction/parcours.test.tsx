// SPDX-License-Identifier: AGPL-3.0-or-later
// Le parcours guide de la demo direction, page par page, tel que le serveur
// l'envoie : l'exercice, le resultat de l'equipe, l'exemple de rapport.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MISSION_DU_MOMENT } from "@/lib/missions/catalogue";
import RapportPage from "./[slug]/rapport/page";
import ResultatPage from "./[slug]/resultat/page";
import DirectionPage from "./page";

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
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const m = MISSION_DU_MOMENT;
const slug = m.slug;
const params = (s: string) => ({ params: Promise.resolve({ slug: s }) });

function html(element: ReactElement): string {
  return renderToStaticMarkup(element);
}
function texte(source: string): string {
  return source
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&nbsp;|[  ]/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
function liens(source: string): string[] {
  return [...source.matchAll(/<a [^>]*href="([^"]+)"/g)].map((x) => x[1]);
}

describe("etape 1 : choisir un exercice", () => {
  const source = html(DirectionPage());
  const lu = texte(source);

  it("presente le cas et mene au resultat de l'equipe", () => {
    expect(lu).toContain(m.titre);
    expect(liens(source)).toContain(`/demo/direction/${slug}/resultat`);
    expect(lu).toContain("Voir le résultat de l'équipe");
  });

  it("laisse jouer le scenario, entrer dans la console ou revenir", () => {
    expect(liens(source)).toContain(`/jouer/${slug}`);
    expect(liens(source)).toContain("/admin");
    expect(liens(source)).toContain("/demo");
  });

  it("annonce l'etape courante et dit que tout est fictif", () => {
    expect(source).toMatch(/<li aria-current="step"[^>]*>1\. L/);
    expect(lu).toContain("Équipe fictive");
    expect(lu).toContain("Aucun message n'est envoyé");
  });
});

describe("etape 2 : le resultat de l'equipe", () => {
  it("donne le compte et son denominateur, en titre", async () => {
    const source = html(await ResultatPage(params(slug)));
    const lu = texte(source);
    expect(source).toMatch(
      /<h1[^>]*>7 personnes sur 12 ont choisi les trois gestes\.<\/h1>/,
    );
    expect(lu).toContain(
      "12 personnes ont joué sur les 14 à qui l'exercice a été proposé.",
    );
  });

  it("donne les trois decisions, chacune avec son compte sur 12", async () => {
    const lu = texte(html(await ResultatPage(params(slug))));
    for (const c of m.choices) expect(lu).toContain(c.label);
    expect(lu).toContain("2 personnes sur 12");
    expect(lu).toContain("3 personnes sur 12");
    expect(lu).toContain("7 personnes sur 12");
  });

  it("ne nomme personne et ne classe personne", async () => {
    const lu = texte(html(await ResultatPage(params(slug))));
    expect(lu).toContain("aucun nom n'apparaît, il n'y a pas de classement");
    // Aucun prenom des comptes de demo, aucune adresse.
    expect(lu).not.toMatch(/Yanis|Sophie|Florian|@/);
  });

  it("mene au rapport, et la barre de repartition est du decor", async () => {
    const source = html(await ResultatPage(params(slug)));
    expect(liens(source)).toContain(`/demo/direction/${slug}/rapport`);
    expect(source).toMatch(/<li aria-current="step"[^>]*>2\. L/);
    expect(source).toContain('aria-hidden="true"');
  });

  it("repond 404 pour un cas inconnu", async () => {
    await expect(ResultatPage(params("inconnu"))).rejects.toThrow("NOT_FOUND");
  });
});

describe("etape 3 : l'exemple de rapport", () => {
  it("reprend le resultat dans un tableau lisible sans la mise en forme", async () => {
    const source = html(await RapportPage(params(slug)));
    const lu = texte(source);
    expect(lu).toContain("Exemple de rapport · données fictives");
    expect(source).toContain("<caption");
    expect(source.match(/<th scope="row"/g)).toHaveLength(m.choices.length);
    expect(lu).toContain("7 personnes sur 12 ont choisi les trois gestes.");
    for (const g of m.gestes) expect(lu).toContain(g.verbe);
    expect(lu).toContain(m.animation.engagement);
  });

  it("dit ce qu'il n'est pas, et mene a la console", async () => {
    const source = html(await RapportPage(params(slug)));
    const lu = texte(source);
    expect(lu).toContain("sans envoi");
    expect(lu).toContain("Le rapport de conformité de la console est un autre");
    expect(liens(source)).toContain("/admin");
    expect(liens(source)).toContain(`/demo/direction/${slug}/resultat`);
    expect(lu).not.toMatch(/Yanis|Sophie|Florian|@/);
  });

  it("repond 404 pour un cas inconnu", async () => {
    await expect(RapportPage(params("inconnu"))).rejects.toThrow("NOT_FOUND");
  });
});

describe("le parcours n'ecrit ni n'envoie rien", () => {
  function fichiers(dossier: string): string[] {
    return readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? fichiers(join(dossier, e.name))
        : e.name.endsWith("page.tsx")
          ? [join(dossier, e.name)]
          : [],
    );
  }
  const pages = fichiers(join(process.cwd(), "app/demo/direction"));

  it("trois pages, sans base, sans action serveur, sans formulaire", () => {
    expect(pages).toHaveLength(3);
    for (const p of pages) {
      const source = readFileSync(p, "utf8");
      expect(source).not.toMatch(/@\/lib\/db|use server|<form|fetch\(/);
      expect(source).toContain("robots: { index: false, follow: false }");
    }
  });
});
