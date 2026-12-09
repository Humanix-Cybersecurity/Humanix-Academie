// SPDX-License-Identifier: AGPL-3.0-or-later
// Le parcours public d'une mission, page par page : accueil, situation,
// decision, fiche, fiche d'animation. Les pages sont rendues telles que le
// serveur les envoie ; aucune n'a besoin de JavaScript pour avancer, donc ce
// que ce test lit est ce qu'un clavier ou un lecteur d'ecran parcourt.
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HeroSection from "@/components/home/HeroSection";
import SuitesMission from "@/components/missions/SuitesMission";
import { lienDemo } from "@/lib/demo-mode/lien-demo";
import { MISSION_DU_MOMENT, MISSIONS } from "@/lib/missions/catalogue";
import { PLAN_FREE_SEATS } from "@/lib/plans";
import AnimationPage from "./[slug]/animation/page";
import DecisionPage from "./[slug]/decision/[choix]/page";
import FichePage from "./[slug]/fiche/page";
import MissionPage from "./[slug]/page";
import JouerPage from "./page";

const hote = vi.hoisted(() => ({ valeur: "humanix-academie.fr" }));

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
vi.mock("next/image", async () => {
  const React = await import("react");
  return {
    default: (p: { alt: string }) => React.createElement("img", { alt: p.alt }),
  };
});
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (chemin: string) => {
    throw new Error(`REDIRECT ${chemin}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: hote.valeur }),
}));
// Le fond et la meteo sont du decor : hors sujet ici.
vi.mock("@/components/HexBackdrop", async () => {
  const React = await import("react");
  return {
    default: (p: { children?: React.ReactNode }) =>
      React.createElement("div", null, p.children),
  };
});
vi.mock("@/components/CyberMeteoBadge", () => ({
  CyberMeteoCompact: () => null,
}));

const m = MISSION_DU_MOMENT;
const slug = m.slug;

function html(element: ReactElement): string {
  return renderToStaticMarkup(element);
}
function texte(source: string): string {
  return source
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&nbsp;|[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ");
}
function liens(source: string): string[] {
  return [...source.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((r) => r[1]);
}
/** Le href du premier lien qui porte la classe donnee. */
function lienDeClasse(source: string, classe: string): string | undefined {
  for (const r of source.matchAll(/<a\b[^>]*>/g)) {
    if (new RegExp(`class="[^"]*\\b${classe}\\b`).test(r[0])) {
      return /href="([^"]*)"/.exec(r[0])?.[1];
    }
  }
  return undefined;
}

beforeEach(() => {
  hote.valeur = "humanix-academie.fr";
  vi.unstubAllEnvs();
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("NEXT_PUBLIC_DEMO_URL", "https://demo.humanix.example");
});

describe("accueil : on fait jouer avant de faire choisir", () => {
  const meteo = {} as never;

  it("le bouton principal mene au scenario, sans compte", () => {
    const source = html(
      <HeroSection meteo={meteo} mission={m} demo={lienDemo(false)} />,
    );
    expect(lienDeClasse(source, "btn-primary")).toBe(`/jouer/${slug}`);
    expect(texte(source)).toContain("Jouer un scénario gratuit · 90 s");
  });

  it("le second bouton mene a la demo d'equipe", () => {
    const source = html(
      <HeroSection meteo={meteo} mission={m} demo={lienDemo(false)} />,
    );
    expect(lienDeClasse(source, "btn-secondary")).toBe(
      "https://demo.humanix.example",
    );
    expect(texte(source)).toContain("Voir la démo équipe");
  });

  it("sur l'instance de demo, ce bouton reste sur place", () => {
    const source = html(
      <HeroSection meteo={meteo} mission={m} demo={lienDemo(true)} />,
    );
    expect(lienDeClasse(source, "btn-secondary")).toBe("/demo");
  });

  it("sans demo, le bouton disparait au lieu de mener a une page 404", () => {
    const source = html(
      <HeroSection meteo={meteo} mission={m} demo={lienDemo(false, "")} />,
    );
    expect(texte(source)).not.toContain("Voir la démo équipe");
    expect(lienDeClasse(source, "btn-secondary")).toBeUndefined();
  });

  it("l'inscription, les tarifs et la connexion restent a un clic", () => {
    const source = html(
      <HeroSection meteo={meteo} mission={m} demo={lienDemo(false)} />,
    );
    expect(liens(source)).toEqual(
      expect.arrayContaining(["/inscription", "/tarifs", "/connexion"]),
    );
  });
});

describe("/jouer", () => {
  it("mene au cas du moment", () => {
    expect(() => JouerPage()).toThrow(`REDIRECT /jouer/${slug}`);
  });
});

describe("la situation", () => {
  const rendre = async () =>
    html(await MissionPage({ params: Promise.resolve({ slug }) }));

  it("montre le message et la question", async () => {
    const t = texte(await rendre());
    expect(t).toContain(m.titre);
    expect(t).toContain(m.message.corps[1]);
    expect(t).toContain(m.question);
  });

  it("chaque decision est un lien vers son debrief, et rien d'autre ne se clique", async () => {
    expect(liens(await rendre())).toEqual(
      m.choices.map((c) => `/jouer/${slug}/decision/${c.id}`),
    );
  });

  it("ne demande rien : ni champ, ni formulaire, ni script", async () => {
    const source = await rendre();
    expect(source).not.toMatch(/<(input|form|textarea|select|button|script)\b/);
  });

  it("ne parle ni d'offre ni d'inscription avant le debrief", async () => {
    expect(texte(await rendre())).not.toMatch(
      /Starter|tarif|inscri|Créer un|abonn|démo équipe/i,
    );
  });

  it("un cas inconnu repond 404", async () => {
    await expect(
      MissionPage({ params: Promise.resolve({ slug: "inconnu" }) }),
    ).rejects.toThrow("NOT_FOUND");
  });
});

describe("le debrief", () => {
  const rendre = async (choix: string) =>
    html(await DecisionPage({ params: Promise.resolve({ slug, choix }) }));

  it.each(m.choices.map((c) => [c.id, c] as const))(
    "decision %s : Hex dit la consequence de CE choix",
    async (id, choix) => {
      const t = texte(await rendre(id));
      expect(t).toContain(choix.consequence);
      expect(t).toContain(choix.feedback);
      for (const autre of m.choices.filter((c) => c.id !== id)) {
        expect(t).not.toContain(autre.feedback);
      }
    },
  );

  it("le bouton principal mene a la fiche, en disant qu'on vient de jouer", async () => {
    expect(lienDeClasse(await rendre("a"), "btn-primary")).toBe(
      `/jouer/${slug}/fiche?suite=1`,
    );
  });

  it("les deux autres decisions restent a portee, et la situation aussi", async () => {
    expect(liens(await rendre("a"))).toEqual([
      `/jouer/${slug}/fiche?suite=1`,
      `/jouer/${slug}/decision/b`,
      `/jouer/${slug}/decision/c`,
      `/jouer/${slug}`,
    ]);
  });

  it("ne parle ni d'offre ni d'inscription : les suites viennent apres", async () => {
    for (const c of m.choices) {
      expect(texte(await rendre(c.id))).not.toMatch(
        /Starter|tarif|inscri|Créer un|abonn|démo équipe/i,
      );
    }
  });

  it("une decision inconnue repond 404", async () => {
    await expect(rendre("z")).rejects.toThrow("NOT_FOUND");
  });
});

describe("la fiche", () => {
  const rendre = async (suite?: string) =>
    html(
      await FichePage({
        params: Promise.resolve({ slug }),
        searchParams: Promise.resolve(suite ? { suite } : {}),
      }),
    );

  it("rappelle les trois gestes", async () => {
    const t = texte(await rendre());
    for (const geste of m.gestes) expect(t).toContain(geste.verbe);
    expect(t).toContain(m.aRetenir);
    expect(m.gestes.map((g) => g.verbe)).toEqual([
      "Suspendre",
      "Vérifier par un canal connu",
      "Alerter",
    ]);
  });

  it("par un lien partage : propose de jouer, et rien d'autre", async () => {
    const source = await rendre();
    expect(lienDeClasse(source, "btn-primary")).toBe(`/jouer/${slug}`);
    expect(texte(source)).not.toMatch(/Starter|tarif|parcours équipe/i);
  });

  it("apres le debrief : propose le parcours d'equipe, la fiche d'animation et Starter", async () => {
    const source = await rendre("1");
    const t = texte(source);
    expect(t).toContain("Découvrir le parcours équipe");
    expect(lienDeClasse(source, "btn-primary")).toBe(
      "https://demo.humanix.example",
    );
    expect(liens(source)).toEqual(
      expect.arrayContaining([
        `/jouer/${slug}/animation`,
        "/signup?plan=starter",
        "/tarifs",
      ]),
    );
    expect(t).toContain(`gratuit jusqu'à ${PLAN_FREE_SEATS.starter} personnes`);
  });

  it("ne promet pas l'exercice de crise avec Starter", async () => {
    expect(texte(await rendre("1"))).not.toMatch(/exercice de crise/i);
  });

  it("« Rejouer avec un autre cas » n'apparait que s'il existe un autre cas", async () => {
    const t = texte(await rendre("1"));
    if (MISSIONS.length < 2) expect(t).not.toContain("Rejouer");
    else expect(t).toContain("Rejouer avec un autre cas");

    const autre = { ...m, slug: "autre-cas" };
    const avec = html(
      <SuitesMission mission={m} autre={autre} demo={lienDemo(false)} />,
    );
    expect(texte(avec)).toContain("Rejouer avec un autre cas · 90 s");
    expect(lienDeClasse(avec, "btn-primary")).toBe("/jouer/autre-cas");
  });

  it("sans demo, le parcours d'equipe mene aux offres", async () => {
    const source = html(
      <SuitesMission mission={m} autre={null} demo={lienDemo(false, "")} />,
    );
    expect(lienDeClasse(source, "btn-primary")).toBe("/tarifs");
  });
});

describe("la fiche d'animation", () => {
  const rendre = async () =>
    texte(html(await AnimationPage({ params: Promise.resolve({ slug }) })));

  it("deroule quinze minutes, de 0 a 15", async () => {
    const t = await rendre();
    expect(t).toContain("Fiche d'animation · 15 minutes");
    expect(t).toContain("0 à 2 min");
    expect(t).toContain("13 à 15 min");
  });

  it("dit que l'exercice de crise en direct ne fait pas partie de Starter", async () => {
    const t = await rendre();
    expect(t).toMatch(
      /exercice de crise en direct.*ne fait pas partie de Starter/i,
    );
    expect(t).toContain(`gratuit jusqu'à ${PLAN_FREE_SEATS.starter} personnes`);
  });
});
