// SPDX-License-Identifier: AGPL-3.0-or-later
// Le NIVEAU de la cyber-meteo ne compte que les ALERTES du CERT-FR. Les avis,
// publies dans un flux distinct et bien plus nombreux, sont affiches pour
// information : les additionner donnait un rouge permanent et une consigne
// de crise (corrige le 2026-12-14). C'est un indicateur Humanix, pas un
// niveau d'alerte officiel : le resume ne parle jamais de crise.
import { describe, expect, it } from "vitest";
import {
  buildSummary,
  computeMeteo,
  levelFor,
  parseRSS,
  type FeedItem,
} from "./index";
import { COLOR_BY_LEVEL } from "@/components/CyberMeteoTopBar";

const MAINTENANT = Date.UTC(2026, 11, 14, 9, 0, 0);
const H = 3600 * 1000;

function item(kind: FeedItem["kind"], heures: number, title = "x"): FeedItem {
  return {
    kind,
    title,
    url: "https://www.cert.ssi.gouv.fr/",
    date: new Date(MAINTENANT - heures * H).toISOString(),
  };
}

describe("niveau de la cyber-météo", () => {
  it.each([
    [0, 0, "vert"],
    [1, 0, "jaune"],
    [1, 1, "jaune"],
    [2, 0, "orange"],
    [3, 1, "orange"],
    [2, 2, "rouge"],
    [4, 0, "rouge"],
  ])("%i alerte(s) sur 7 j dont %i en 24 h : %s", (j7, h24, attendu) => {
    expect(levelFor(j7, h24)).toBe(attendu);
  });

  it("les avis ne pèsent pas : 39 avis et aucune alerte restent au vert", () => {
    const avis = Array.from({ length: 39 }, (_, i) => item("avis", i + 1));
    const meteo = computeMeteo(avis, MAINTENANT);
    expect(meteo.level).toBe("vert");
    expect(meteo.alertsLast7d).toBe(0);
    expect(meteo.advisoriesLast7d).toBe(39);
  });

  it("le relevé du 2026-12-14 : 3 alertes et 39 avis donnent orange", () => {
    const items = [
      item("alerte", 100, "Vulnérabilité dans Fortinet FortiManager"),
      item("alerte", 120, "Vulnérabilité dans Cisco Secure Email Gateway"),
      item("alerte", 125, "Vulnérabilité dans Microsoft Exchange Server"),
      item("alerte", 24 * 30, "ancienne alerte"),
      ...Array.from({ length: 39 }, (_, i) => item("avis", i + 30)),
      item("avis", 24 * 20),
    ];
    const meteo = computeMeteo(items, MAINTENANT);
    expect(meteo.level).toBe("orange");
    expect(meteo.label).toBe("Élevée");
    expect(meteo.alertsLast7d).toBe(3);
    expect(meteo.alertsLast24h).toBe(0);
    expect(meteo.advisoriesLast7d).toBe(39);
    expect(meteo.advisoriesTruncated).toBe(false);
    expect(meteo.summary).toContain("3 alertes CERT-FR publiées sur 7 jours");
    expect(meteo.summary).toContain("39 avis de sécurité");
    expect(meteo.summary).toContain("Microsoft");
    // Les alertes de la semaine passent avant les avis, meme plus recents.
    expect(meteo.topAlerts.slice(0, 3).map((a) => a.title)).toEqual([
      "Vulnérabilité dans Fortinet FortiManager",
      "Vulnérabilité dans Cisco Secure Email Gateway",
      "Vulnérabilité dans Microsoft Exchange Server",
    ]);
    expect(meteo.topAlerts).toHaveLength(5);
  });

  it("signale un flux d'avis plafonné", () => {
    const avis = Array.from({ length: 40 }, (_, i) => item("avis", i + 1));
    const meteo = computeMeteo(avis, MAINTENANT);
    expect(meteo.advisoriesTruncated).toBe(true);
    expect(meteo.summary).toContain("Au moins 40 avis de sécurité");
  });
});

describe("résumé de la cyber-météo", () => {
  const avis = { count: 39, truncated: false };

  it("ne parle jamais de crise", () => {
    for (const [niveau, j7, h24] of [
      ["vert", 0, 0],
      ["jaune", 1, 1],
      ["orange", 3, 0],
      ["rouge", 5, 2],
    ] as const) {
      const resume = buildSummary(niveau, j7, h24, [], avis);
      expect(resume).not.toMatch(/crise|critique/i);
      expect(resume).toContain("sans effet sur le niveau");
    }
  });

  it("accorde le singulier et tait les 24 h vides", () => {
    expect(
      buildSummary("jaune", 1, 0, [], { count: 0, truncated: false }),
    ).toBe("1 alerte CERT-FR publiée sur 7 jours.");
    expect(buildSummary("vert", 0, 0, [], { count: 0, truncated: false })).toBe(
      "Aucune alerte CERT-FR publiée sur 7 jours.",
    );
  });
});

describe("lecture des flux", () => {
  it("garde la nature de chaque publication", () => {
    const xml =
      "<rss><channel><item><title><![CDATA[Titre]]></title>" +
      "<link>https://www.cert.ssi.gouv.fr/alerte/X/</link>" +
      "<pubDate>Wed, 09 Dec 2026 00:00:00 +0000</pubDate></item></channel></rss>";
    expect(parseRSS(xml, "alerte")).toEqual([
      {
        title: "Titre",
        url: "https://www.cert.ssi.gouv.fr/alerte/X/",
        date: "2026-12-09T00:00:00.000Z",
        kind: "alerte",
      },
    ]);
  });
});

describe("barre colorée du haut de page", () => {
  it("a une couleur distincte pour chacun des quatre niveaux", () => {
    expect(Object.keys(COLOR_BY_LEVEL).sort()).toEqual([
      "jaune",
      "orange",
      "rouge",
      "vert",
    ]);
    expect(new Set(Object.values(COLOR_BY_LEVEL)).size).toBe(4);
  });
});
