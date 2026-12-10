// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHEMIN_CONSOLE,
  CHEMIN_DIRECTION,
  cheminRapportEquipe,
  cheminResultatEquipe,
  compteSur,
  exercicesDirection,
  phraseParticipation,
  phraseReussite,
  resultatEquipe,
} from "@/lib/demo-mode/exercice-direction";
import { MISSIONS } from "@/lib/missions/catalogue";
import type { MissionCase } from "@/lib/missions/types";

const rib = MISSIONS.find((m) => m.slug === "rib-fournisseur")!;

describe("le resultat d'equipe de la demo direction", () => {
  it("chaque cas publie a un resultat d'equipe ecrit", () => {
    expect(exercicesDirection().map((m) => m.slug)).toEqual(
      MISSIONS.map((m) => m.slug),
    );
  });

  it.each(MISSIONS.map((m) => [m.slug, m] as const))(
    "%s : les comptes se tiennent",
    (_slug, mission) => {
      const r = resultatEquipe(mission)!;
      // Une ligne par decision du scenario, dans son ordre.
      expect(r.lignes.map((l) => l.choix.id)).toEqual(
        mission.choices.map((c) => c.id),
      );
      // Le denominateur est la somme des lignes : personne n'est compte
      // deux fois, personne ne manque.
      expect(r.lignes.reduce((s, l) => s + l.nombre, 0)).toBe(r.participantes);
      expect(r.participantes).toBeGreaterThan(0);
      expect(r.participantes).toBeLessThanOrEqual(r.invitees);
      // La reussite est le compte de la seule decision « good ».
      const bonne = r.lignes.find((l) => l.choix.outcome === "good")!;
      expect(r.reussite).toBe(bonne.nombre);
      for (const l of r.lignes) {
        expect(Number.isInteger(l.nombre)).toBe(true);
        expect(l.nombre).toBeGreaterThanOrEqual(0);
      }
    },
  );

  it("les phrases disent toujours le denominateur", () => {
    const r = resultatEquipe(rib)!;
    expect(phraseReussite(r)).toBe(
      "7 personnes sur 12 ont choisi les trois gestes.",
    );
    expect(phraseParticipation(r)).toBe(
      "12 personnes ont joué sur les 14 à qui l'exercice a été proposé.",
    );
    expect(compteSur(2, 12)).toBe("2 personnes sur 12");
    expect(compteSur(1, 12)).toBe("1 personne sur 12");
    expect(compteSur(0, 12)).toBe("0 personne sur 12");
  });

  it("l'accord suit le nombre", () => {
    const une = { invitees: 3, participantes: 1, reussite: 1, lignes: [] };
    expect(phraseReussite(une)).toBe(
      "1 personne sur 1 a choisi les trois gestes.",
    );
    expect(phraseParticipation(une)).toBe(
      "1 personne a joué sur les 3 à qui l'exercice a été proposé.",
    );
  });

  it("un cas sans resultat ecrit n'entre pas dans le parcours", () => {
    const inconnu = { ...rib, slug: "cas-sans-resultat" } as MissionCase;
    expect(resultatEquipe(inconnu)).toBeNull();
  });

  it("les chemins restent sous /demo, que le layout ferme hors demo", () => {
    expect(CHEMIN_DIRECTION).toBe("/demo/direction");
    expect(cheminResultatEquipe("x")).toBe("/demo/direction/x/resultat");
    expect(cheminRapportEquipe("x")).toBe("/demo/direction/x/rapport");
    expect(CHEMIN_CONSOLE).toBe("/admin");
  });

  it("rien n'est lu en base ni envoye : le module n'importe que le catalogue", () => {
    const source = readFileSync(
      join(process.cwd(), "lib/demo-mode/exercice-direction.ts"),
      "utf8",
    );
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(imports)].sort()).toEqual([
      "./parcours-guide",
      "@/lib/missions/catalogue",
      "@/lib/missions/types",
    ]);
  });

  it("la carte « Dirigeant » de /demo propose les deux entrees", () => {
    const page = readFileSync(join(process.cwd(), "app/demo/page.tsx"), "utf8");
    const carte = page.slice(
      page.indexOf('id: "admin"'),
      page.indexOf('id: "moderator"'),
    );
    expect(carte).toContain("target: CHEMIN_DIRECTION");
    expect(carte).toContain("target: CHEMIN_CONSOLE");
    expect(carte).toContain("Voir un exercice d'équipe");
  });
});
