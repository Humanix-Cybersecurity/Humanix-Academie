// SPDX-License-Identifier: AGPL-3.0-or-later
// Le lien de demo, rendu dans les deux ecrans ou il trompait le plus : celui
// qu'un client voit quand son offre ne suffit pas, et la page 404 elle-meme.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotFound from "@/app/not-found";
import PlanGate from "@/components/PlanGate";

const PUBLIQUE = "https://demo.humanix.example";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "academie.example" }),
}));

const ecrans = {
  "offre insuffisante": () =>
    PlanGate({ feature: "api", currentPlan: "starter", requiredPlan: "pro" }),
  "page 404": () => NotFound(),
};

const liensDemo = (html: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>/g)]
    .filter(([, href]) => href === "/demo" || href === PUBLIQUE)
    .map(([balise, href]) => ({ href, onglet: balise.includes("_blank") }));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("NEXT_PUBLIC_DEMO_URL", PUBLIQUE);
});

describe.each(Object.entries(ecrans))("%s", (_nom, ecran) => {
  it("en production : la démo publique, dans un nouvel onglet", async () => {
    const html = renderToStaticMarkup(await ecran());
    expect(liensDemo(html)).toEqual([{ href: PUBLIQUE, onglet: true }]);
    expect(html).not.toContain("retourne sur /demo");
  });

  it("sur l'instance de demo : la page locale", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const html = renderToStaticMarkup(await ecran());
    expect(liensDemo(html)).toEqual([{ href: "/demo", onglet: false }]);
  });

  it("sans demo, chez un auto-hebergeur : aucun lien", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_URL", "");
    const html = renderToStaticMarkup(await ecran());
    expect(liensDemo(html)).toEqual([]);
    expect(html).not.toContain("démo");
  });
});
