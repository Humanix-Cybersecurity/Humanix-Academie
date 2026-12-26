// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un remerciement promis est un remerciement tenu, et tenu partout.
//
// SECURITY.md promet a qui signale une faille son nom dans la section « Hall
// of Fame » et une mention dans le journal de la version corrigee ; la page
// /securite/rapport-audit promet un credit « sur ce rapport et la page
// /securite ». Jusqu'au 24 decembre 2026, aucune de ces pages n'avait de
// place pour un nom : la promesse ne pouvait pas etre tenue.
//
// La liste vit dans lib/securite/remerciements.ts. Ce test verifie que
// chaque entree est complete, et qu'elle figure aux quatre endroits promis.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RapportAuditPage from "@/app/securite/rapport-audit/page";
import SecuritePage from "@/app/securite/page";
import Remerciements from "@/components/securite/Remerciements";
import {
  GRAVITES,
  REMERCIEMENTS,
  lienAvis,
  type Remerciement,
} from "./remerciements";

const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

// L'alphabet des identifiants d'avis de GitHub : ni 0, ni 1, ni voyelle.
const AVIS = /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/;

// La page que la personne a donnee, en https et telle quelle. Une messagerie
// enrobe les liens qu'elle affiche dans une adresse de redirection, qui porte
// la vraie en parametre : copiee ainsi, elle ne mene plus chez la personne.
const pageDirecte = (lien: string) =>
  /^https:\/\/\S+$/.test(lien) &&
  !/https?(:\/\/|%3a%2f%2f|-3a__)/i.test(lien.slice("https://".length));

/** Ce qui manque a une entree pour etre publiee, ou rien. */
function defauts(r: Remerciement): string[] {
  const jour = new Date(`${r.date}T00:00:00Z`);
  const vrai =
    !Number.isNaN(jour.getTime()) && jour.toISOString().slice(0, 10) === r.date;
  return [
    AVIS.test(r.avis) ? null : `${r.avis} n'est pas un identifiant d'avis`,
    vrai ? null : `${r.date} n'est pas un jour du calendrier`,
    /^\d+\.\d+\.\d+$/.test(r.version) ? null : `version ${r.version}`,
    GRAVITES.includes(r.gravite) ? null : `gravite ${r.gravite}`,
    r.nom.trim() === r.nom && r.nom ? null : "nom vide ou mal borne",
    r.sujet && !/[.!?]$/.test(r.sujet) ? null : "sujet vide ou ponctue",
    !r.lien || pageDirecte(r.lien) ? null : `lien ${r.lien}`,
  ].filter((d): d is string => d !== null);
}

/** Le texte d'une balise ou d'un lien Markdown, sans sa mise en forme. */
const enClair = (cellule: string) =>
  cellule.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();

/** Les lignes du tableau de la section « Hall of Fame » de SECURITY.md. */
function tableau(): string[][] {
  const [, section = ""] =
    /\n## Hall of Fame\n([\s\S]*?)\n(?:---|## )/.exec(lire("SECURITY.md")) ??
    [];
  return section
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .slice(2)
    .map((l) =>
      l
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim()),
    );
}

/** La section d'une version dans CHANGELOG.md. */
function journal(version: string): string {
  const texte = lire("CHANGELOG.md");
  const debut = texte.indexOf(`\n## [${version}]`);
  if (debut < 0) return "";
  const fin = texte.indexOf("\n## [", debut + 1);
  return texte.slice(debut, fin < 0 ? undefined : fin);
}

describe("les remerciements pour un signalement de securite", () => {
  it("sont complets : avis publie, jour, version, gravite", () => {
    expect(REMERCIEMENTS.flatMap(defauts)).toEqual([]);
    const avis = REMERCIEMENTS.map((r) => r.avis);
    expect(new Set(avis).size).toBe(avis.length);
    // Du plus recent au plus ancien.
    const jours = REMERCIEMENTS.map((r) => r.date);
    expect(jours).toEqual([...jours].sort().reverse());
  });

  it("figurent dans la section Hall of Fame de SECURITY.md", () => {
    expect(
      tableau().map(([date, qui, quoi, gravite]) => ({
        date,
        nom: enClair(qui),
        lien: /\]\(([^)]+)\)/.exec(qui)?.[1],
        quoi,
        gravite: gravite.toLowerCase(),
      })),
    ).toEqual(
      REMERCIEMENTS.map((r) => ({
        date: r.date,
        nom: r.nom,
        lien: r.lien,
        quoi: `${r.sujet}, corrigé en ${r.version} ([${r.avis}](${lienAvis(r.avis)}))`,
        gravite: r.gravite,
      })),
    );
  });

  it("figurent dans le journal de la version corrigee", () => {
    for (const r of REMERCIEMENTS) {
      const section = journal(r.version).replace(/\s+/g, " ");
      expect(section, `${r.nom}, ${r.version}`).toContain(r.nom);
      expect(section, `${r.avis}, ${r.version}`).toContain(r.avis);
    }
  });

  it("figurent sur /securite et sur /securite/rapport-audit", () => {
    const pages = {
      "/securite": renderToStaticMarkup(SecuritePage()),
      "/securite/rapport-audit": renderToStaticMarkup(RapportAuditPage()),
    };
    for (const [page, html] of Object.entries(pages))
      for (const r of REMERCIEMENTS) {
        expect(html, `${r.nom} sur ${page}`).toContain(r.nom);
        expect(html, `${r.avis} sur ${page}`).toContain(
          `href="${lienAvis(r.avis)}"`,
        );
      }
    // Le nom mene a la page que la personne a donnee, quand elle en a donne.
    // Dans un attribut, React ecrit « & » sous sa forme echappee.
    const attribut = (adresse = "") => adresse.replace(/&/g, "&amp;");
    for (const [page, html] of Object.entries(pages))
      for (const r of REMERCIEMENTS.filter((r) => r.lien))
        expect(html, `la page de ${r.nom} sur ${page}`).toContain(
          `<a href="${attribut(r.lien)}" rel="noopener noreferrer"`,
        );
    // SECURITY.md renvoie a cette ancre, la page du rapport a cette page.
    expect(pages["/securite"]).toContain('id="signalements"');
    expect(lire("SECURITY.md")).toContain("/securite#signalements");
  });

  it("disent qu'il n'y en a pas quand la liste est vide", () => {
    const html = renderToStaticMarkup(<Remerciements entrees={[]} />);
    expect(html).toContain("Aucun signalement externe");
    expect(html).not.toContain("<li");
  });

  it("sont bien juges : une entree a completer est refusee", () => {
    const bonne: Remerciement = {
      date: "2026-12-24",
      nom: "Camille Martin",
      sujet: "Exemple",
      gravite: "moyenne",
      avis: "GHSA-cfgh-jmpq-rvwx",
      version: "1.0.0",
    };
    expect(defauts(bonne)).toEqual([]);
    expect(
      defauts({
        ...bonne,
        date: "2026-02-30",
        avis: "GHSA-0000-0000-0000",
        sujet: "Exemple.",
        lien: "http://exemple.example",
      }),
    ).toEqual([
      "GHSA-0000-0000-0000 n'est pas un identifiant d'avis",
      "2026-02-30 n'est pas un jour du calendrier",
      "sujet vide ou ponctue",
      "lien http://exemple.example",
    ]);
    // Le lien tel qu'une messagerie l'enrobe, en clair ou encode.
    const enrobes = [
      "https://www.google.com/url?q=https://exemple.example/camille&source=gmail",
      "https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexemple.example%2Fcamille",
      "https://urldefense.proofpoint.com/v2/url?u=https-3A__exemple.example_camille",
    ];
    expect(enrobes.flatMap((lien) => defauts({ ...bonne, lien }))).toEqual(
      enrobes.map((lien) => `lien ${lien}`),
    );
    expect(
      defauts({ ...bonne, lien: "https://exemple.example/camille?page=1#moi" }),
    ).toEqual([]);
    const html = renderToStaticMarkup(
      <Remerciements
        entrees={[{ ...bonne, lien: "https://exemple.example/camille" }]}
      />,
    );
    expect(html).toContain("24 décembre 2026");
    expect(html).toContain('href="https://exemple.example/camille"');
    expect(html).toContain(`href="${lienAvis(bonne.avis)}"`);
  });
});
