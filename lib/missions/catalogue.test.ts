// SPDX-License-Identifier: AGPL-3.0-or-later
// Regles d'ecriture d'une mission publique. Une mission est une donnee : ce
// test est ce qui garantit qu'un nouveau cas tient dans le format, sans que
// personne ait a relire l'interface.
import { describe, expect, it } from "vitest";
import {
  MISSIONS,
  MISSION_DU_MOMENT,
  autreMission,
  cheminDecision,
  cheminFiche,
  cheminMission,
  dureeAffichee,
  getMission,
} from "./catalogue";
import type { MissionCase } from "./types";

/** Tout le texte qu'une mission peut afficher. */
function textes(m: MissionCase): string[] {
  return [
    m.titre,
    m.accroche,
    m.contexte,
    m.message.canal,
    m.message.expediteur,
    m.message.objet ?? "",
    ...m.message.corps,
    m.message.pieceJointe ?? "",
    ...m.indices,
    m.question,
    ...m.choices.flatMap((c) => [c.label, c.consequence, c.feedback]),
    m.titreFiche,
    ...m.gestes.flatMap((g) => [g.verbe, g.detail]),
    m.aRetenir,
    m.animation.objectif,
    m.animation.materiel,
    ...m.animation.etapes.flatMap((e) => [e.titre, e.consigne]),
    ...m.animation.questions,
    m.animation.engagement,
  ];
}

describe("catalogue des missions publiques", () => {
  it("publie au moins un cas, et le cas du moment en fait partie", () => {
    expect(MISSIONS.length).toBeGreaterThan(0);
    expect(MISSIONS).toContain(MISSION_DU_MOMENT);
  });

  it("le lien stable du premier cas ne change pas", () => {
    // Publie sur LinkedIn, dans la veille et la librairie : ne pas renommer.
    expect(getMission("rib-fournisseur")).not.toBeNull();
    expect(cheminMission("rib-fournisseur")).toBe("/jouer/rib-fournisseur");
  });

  it("les slugs sont uniques et en ASCII strict", () => {
    const slugs = MISSIONS.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("un slug inconnu ne rend rien", () => {
    expect(getMission("inconnu")).toBeNull();
    expect(autreMission("inconnu")).toBeNull();
  });

  it("« un autre cas » n'existe que si le catalogue en compte deux", () => {
    for (const m of MISSIONS) {
      const autre = autreMission(m.slug);
      if (MISSIONS.length < 2) expect(autre).toBeNull();
      else expect(autre?.slug).not.toBe(m.slug);
    }
  });

  it("les chemins d'une mission", () => {
    expect(cheminDecision("x", "b")).toBe("/jouer/x/decision/b");
    expect(cheminFiche("x")).toBe("/jouer/x/fiche");
    expect(cheminFiche("x", true)).toBe("/jouer/x/fiche?suite=1");
  });

  it("la duree s'ecrit en secondes sous deux minutes", () => {
    expect(dureeAffichee(90)).toBe("90 s");
    expect(dureeAffichee(180)).toBe("3 min");
  });
});

describe.each(MISSIONS.map((m) => [m.slug, m] as const))(
  "mission %s",
  (_slug, m) => {
    it("propose trois decisions, dont une seule tient les trois gestes", () => {
      expect(m.choices).toHaveLength(3);
      expect(new Set(m.choices.map((c) => c.id)).size).toBe(3);
      expect(m.choices.filter((c) => c.outcome === "good")).toHaveLength(1);
      for (const c of m.choices) {
        expect(c.id).toMatch(/^[a-z]$/);
        expect(c.label.length).toBeGreaterThan(20);
        expect(c.consequence.length).toBeGreaterThan(10);
        expect(c.feedback.length).toBeGreaterThan(80);
      }
    });

    it("a trois gestes et une phrase a retenir", () => {
      expect(m.gestes).toHaveLength(3);
      expect(m.aRetenir.length).toBeGreaterThan(20);
    });

    it("se joue en deux minutes au plus", () => {
      expect(m.dureeSecondes).toBeGreaterThan(0);
      expect(m.dureeSecondes).toBeLessThanOrEqual(120);
    });

    it("ne contient aucun lien ni adresse web", () => {
      for (const t of textes(m)) {
        expect(t).not.toMatch(/https?:\/\//i);
        expect(t).not.toMatch(/\bwww\./i);
        expect(t).not.toMatch(/<a\b|\]\(/i);
      }
    });

    it("ne contient aucune coordonnee bancaire, meme fictive", () => {
      for (const t of textes(m)) {
        // IBAN (deux lettres, deux chiffres, puis au moins dix caracteres),
        // BIC, ou suite de chiffres de la longueur d'un numero de carte.
        expect(t.replace(/\s/g, "")).not.toMatch(/[A-Z]{2}\d{2}[A-Z0-9]{10,}/);
        expect(t).not.toMatch(/\b[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?\b/);
        expect(t.replace(/[\s-]/g, "")).not.toMatch(/\d{13,}/);
      }
    });

    it("n'invente d'adresse de messagerie que sous .example", () => {
      for (const t of textes(m)) {
        for (const adresse of t.match(/[\w.+-]+@[\w.-]+/g) ?? []) {
          expect(adresse).toMatch(/\.example$/);
        }
      }
    });

    it("Hex explique sans juger", () => {
      for (const c of m.choices) {
        expect(c.feedback).not.toMatch(
          /\b(erreur|faute|naïf|naïve|imprudent|aurais dû|tu as eu tort|négligen)/i,
        );
      }
    });

    it("la fiche d'animation tient en quinze minutes", () => {
      const total = m.animation.etapes.reduce((s, e) => s + e.minutes, 0);
      expect(total).toBe(15);
      expect(m.animation.questions.length).toBeGreaterThanOrEqual(3);
    });

    it("ne presuppose pas le genre de la personne", () => {
      for (const t of textes(m)) {
        expect(t).not.toMatch(/·e\b|\(e\)|\bvalideur\b|\ble responsable\b/i);
      }
    });
  },
);
