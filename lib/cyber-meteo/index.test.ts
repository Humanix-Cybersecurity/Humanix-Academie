// SPDX-License-Identifier: AGPL-3.0-or-later
// Le compteur additionne les AVIS et les ALERTES du CERT-FR, deux flux que
// le CERT-FR publie separement. Le resume ne doit donc jamais appeler ce
// total des « alertes », ni parler de crise : c'est un volume de
// publications, calcule par Humanix, pas un niveau d'alerte officiel.
import { describe, expect, it } from "vitest";
import { buildSummary, type AlertLevel } from "./index";

const NIVEAUX: AlertLevel[] = ["vert", "jaune", "orange", "rouge"];

describe("résumé de la cyber-météo", () => {
  it.each(NIVEAUX)("niveau %s : parle de publications", (niveau) => {
    const resume = buildSummary(niveau, 42, 3, []);
    expect(resume).toContain("42");
    expect(resume).toMatch(/publications? CERT-FR/);
    expect(resume).not.toMatch(/alerte|crise|critique/i);
  });

  it("accorde le singulier", () => {
    expect(buildSummary("vert", 1, 0, [])).toContain("1 publication CERT-FR");
    expect(buildSummary("vert", 0, 0, [])).toContain("0 publication CERT-FR");
  });

  it("au niveau le plus haut, les thèmes restent un simple contexte", () => {
    const resume = buildSummary("rouge", 42, 0, [
      { title: "Vulnérabilité dans Microsoft Exchange", date: "", url: "" },
    ]);
    expect(resume).toContain("Thèmes dominants : Microsoft");
    expect(resume).not.toMatch(/alerte|crise|critique/i);
  });
});
