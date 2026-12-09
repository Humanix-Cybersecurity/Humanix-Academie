// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import matter from "gray-matter";
import {
  CHEMIN_EXPLORATION_APPRENANT,
  SITUATION_APPRENANT,
  cheminSituationApprenant,
} from "@/lib/demo-mode/parcours-guide";

const fichier = join(
  process.cwd(),
  "content/saisons-demo",
  SITUATION_APPRENANT.saison,
  `${SITUATION_APPRENANT.episode}.mdx`,
);

describe("l'entree guidee de la demo apprenant", () => {
  it("mene a un episode des saisons de demo, livre avec le depot", () => {
    expect(() => readFileSync(fichier, "utf8")).not.toThrow();
    expect(cheminSituationApprenant()).toBe(
      "/apprendre/reconnaitre-phishing/01-domaine",
    );
  });

  it("cet episode s'ouvre sur une situation et trois decisions", () => {
    const { data } = matter(readFileSync(fichier, "utf8"));
    expect(String(data.scenario).trim().length).toBeGreaterThan(80);
    expect(data.choices).toHaveLength(3);
    const bonnes = (data.choices as { outcome: string }[]).filter(
      (c) => c.outcome === "good",
    );
    expect(bonnes).toHaveLength(1);
    expect(data.durationMinutes).toBeLessThanOrEqual(5);
  });

  it("l'exploration libre reste le parcours complet", () => {
    expect(CHEMIN_EXPLORATION_APPRENANT).toBe("/apprendre");
  });

  it("la page de demo propose les deux entrees pour l'apprenant", () => {
    const page = readFileSync(join(process.cwd(), "app/demo/page.tsx"), "utf8");
    const carte = page.slice(
      page.indexOf('id: "learner"'),
      page.indexOf('id: "admin"'),
    );
    expect(carte).toContain("target: cheminSituationApprenant()");
    expect(carte).toContain("target: CHEMIN_EXPLORATION_APPRENANT");
    expect(carte).toContain("Jouer une situation");
    // Les deux entrees passent par le meme compte de demo.
    expect(page).toContain("loginAs(r.id, r.email, r.secondaire!.target)");
  });

  it("la connexion de demo demande un JSON, pas une redirection a suivre", () => {
    const page = readFileSync(join(process.cwd(), "app/demo/page.tsx"), "utf8");
    expect(page).toContain('"X-Auth-Return-Redirect": "1"');
    // Changement de compte : chargement complet, l'en-tete se met a jour.
    expect(page).toContain("window.location.assign(target)");
    expect(page).not.toContain("router.push(");
  });
});
