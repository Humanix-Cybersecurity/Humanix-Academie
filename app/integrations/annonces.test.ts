// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que les pages publiques annoncent des connecteurs et du format OSCAL.
//
// Releve du 1er decembre 2026, apres la correction des deux ponts de la
// boucle fermee : plusieurs pages disaient encore des choses fausses ou que
// rien ne prouve.
//   - Vade etait dit « souverain » francais. Il a ete rachete par l'allemand
//     Hornetsecurity (mars 2024), lui-meme par l'americain Proofpoint
//     (decembre 2025).
//   - /presse comptait « 11 connecteurs livres », dont les deux ponts en beta,
//     quand le hub en compte autrement.
//   - Le format OSCAL etait dit compatible avec des outils nommes (Eramba,
//     OpenSCAP, RegScale...) et importable « en 1 clic » dans CISO Assistant :
//     aucun import n'a ete essaye. Eramba etait dit suisse : son editeur est
//     a Londres.
//   - Deux pages renvoyaient vers des depots GitHub qui n'existent pas.
//
// Releve du 24 decembre 2026 : le complement Outlook etait dit « livre » et
// « compatible Outlook Web, Desktop, Mobile ». Son volet ne peut pas se
// charger dans Outlook, la politique de securite de proxy.ts le refuse. Le
// hub le range en « roadmap », sa page le dit en tete, et le compteur de
// /presse ne le compte plus.
//
// Un test ne sait pas ce qui est vrai dans le monde : il garde ce qui a ete
// corrige, et il lie les pages entre elles (le compteur de /presse est celui
// du hub). Sur le modele de connectors/mcp-server/src/annonces.test.ts.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "@/proxy";

const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const lire = (...chemin: string[]) =>
  readFileSync(path.join(RACINE, ...chemin), "utf8");
/** Le texte sans retours a la ligne : une phrase de JSX tient sur plusieurs. */
const aPlat = (texte: string) => texte.replace(/\s+/g, " ");

function fichiers(dossier: string, motif: RegExp): string[] {
  const racine = path.join(RACINE, dossier);
  if (!existsSync(racine)) return [];
  const trouves: string[] = [];
  const marcher = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const chemin = path.join(d, e.name);
      if (e.isDirectory()) marcher(chemin);
      else if (motif.test(e.name) && !/\.test\.tsx?$/.test(e.name))
        trouves.push(path.relative(RACINE, chemin));
    }
  };
  marcher(racine);
  return trouves;
}

// Ce que le public lit : les pages, les composants, les textes de lib/, et
// les documents du depot.
const PAGES = [
  ...fichiers("app", /\.tsx?$/),
  ...fichiers("components", /\.tsx?$/),
  ...fichiers("lib", /\.ts$/),
];
const DOCUMENTS = [...fichiers("docs", /\.md$/), "README.md"];

// Les entrees du hub : une source, que d'autres pages recopiaient a la main.
type Entree = { slug: string; name: string; status: string; origin: string };
function entreesDuHub(): Array<Entree & { bloc: string }> {
  const hub = lire("app/integrations/page.tsx");
  const tableau =
    /const INTEGRATIONS: Integration\[\] = \[([\s\S]*?)\n\];/.exec(hub)?.[1];
  expect(tableau, "tableau INTEGRATIONS introuvable").toBeDefined();
  return (tableau ?? "")
    .split(/\n  \{\n/)
    .slice(1)
    .map((bloc) => {
      const champ = (nom: string) =>
        new RegExp(`${nom}: "([^"]*)"`).exec(bloc)?.[1] ?? "";
      return {
        bloc,
        slug: champ("slug"),
        name: champ("name"),
        status: champ("status"),
        origin: champ("origin"),
      };
    });
}

describe("le hub des integrations", () => {
  const entrees = entreesDuHub();

  it("se lit : assez d'entrees, toutes completes", () => {
    expect(entrees.length).toBeGreaterThan(15);
    for (const e of entrees) {
      expect(e.slug, e.bloc.slice(0, 60)).not.toBe("");
      expect(["live", "beta", "roadmap", "on-demand"]).toContain(e.status);
      expect(["FR", "EU", "UK", "US", "Standard"]).toContain(e.origin);
    }
  });

  it("le pont des filtres de messagerie n'est pas presente comme francais", () => {
    // C'est un recepteur generique, et Vade n'est plus un editeur francais.
    const pont = entrees.find((e) => e.slug === "mailinblack-vade");
    expect(pont?.origin).toBe("Standard");
    expect(pont?.bloc).not.toContain("🇫🇷");
  });

  it("Eramba n'est dit ni suisse ni de l'Union europeenne", () => {
    const eramba = entrees.find((e) => e.slug === "eramba");
    expect(eramba?.origin).toBe("UK");
    expect(eramba?.bloc).not.toMatch(/suisse/i);
  });

  it("une origine affichee a sa pastille", () => {
    const hub = lire("app/integrations/page.tsx");
    for (const origine of new Set(entrees.map((e) => e.origin)))
      if (origine !== "Standard")
        expect(hub, origine).toContain(`origin === "${origine}"`);
  });
});

describe("Vade", () => {
  it("n'est dit ni souverain ni francais, nulle part", () => {
    for (const fichier of [...PAGES, ...DOCUMENTS]) {
      // La fiche du pont explique justement qu'aucun editeur ne documente de
      // webhook ; le plan a 12 mois est un document date.
      if (fichier === "docs/INTEGRATIONS_ECOSYSTEME.md") continue;
      for (const ligne of lire(fichier).split("\n"))
        if (/\bVade\b/.test(ligne))
          expect(ligne, fichier).not.toMatch(/souverain|🇫🇷|français/i);
    }
  });
});

describe("le compteur de la page presse", () => {
  const entrees = entreesDuHub();
  const livres = entrees.filter((e) => e.status === "live");
  const beta = entrees.filter((e) => e.status === "beta");
  const presse = aPlat(lire("app/presse/page.tsx"));

  // Le nom que la page presse donne a chaque connecteur du hub.
  const NOMS: Record<string, string> = {
    "ciso-assistant": "CISO Assistant",
    oscal: "format OSCAL",
    webhooks: "webhooks signés",
    scim: "SCIM v2",
    gmail: "Gmail",
    "mcp-server": "serveur MCP",
    sentinel: "Sentinel",
    splunk: "Splunk",
    "cef-format": "format CEF",
    lucca: "Lucca",
    glpi: "GLPI",
    cybermalveillance: "CyberMalveillance.gouv.fr",
    sekoia: "Sekoia.io",
    harfanglab: "HarfangLab",
    "mailinblack-vade": "pont pour les filtres de messagerie",
  };
  const listes =
    /"(\d+) livrés \(([^)]*)\) et (\d+) en bêta, jamais essayés sur un système réel \(([^)]*)\)"/.exec(
      presse,
    );
  const nommes = (liste: string) => liste.split(",").map((n) => n.trim());

  it("est celui du hub, partout ou la page donne un chiffre", () => {
    expect(livres.length).toBeGreaterThan(0);
    const chiffresLivres = [...presse.matchAll(/(\d+) livrés/g)].map((m) =>
      Number(m[1]),
    );
    const chiffresBeta = [...presse.matchAll(/(\d+) en bêta/g)].map((m) =>
      Number(m[1]),
    );
    // La fiche d'identite et le lien vers le hub : deux endroits au moins.
    expect(chiffresLivres.length).toBeGreaterThanOrEqual(2);
    expect(chiffresBeta.length).toBeGreaterThanOrEqual(2);
    for (const n of chiffresLivres) expect(n).toBe(livres.length);
    for (const n of chiffresBeta) expect(n).toBe(beta.length);
    // Avant : « 11 (..., HarfangLab, Mailinblack, Vade) » sous le titre
    // « Connecteurs natifs livrés », et un lien « 11 livrés, dont 9 souverains ».
    expect(presse).not.toContain("Connecteurs natifs livrés");
    expect(presse).not.toMatch(/"11 \(/);
    expect(presse).not.toMatch(/dont \d+ souverains/);
  });

  it("nomme chaque connecteur du hub dans la liste de son statut", () => {
    expect(listes).not.toBeNull();
    const [, , listeLivres, , listeBeta] = listes!;
    expect(Object.keys(NOMS).sort()).toEqual(
      [...livres, ...beta].map((e) => e.slug).sort(),
    );
    expect(nommes(listeLivres).sort()).toEqual(
      livres.map((e) => NOMS[e.slug]).sort(),
    );
    expect(nommes(listeBeta).sort()).toEqual(
      beta.map((e) => NOMS[e.slug]).sort(),
    );
  });

  it("les connecteurs jamais essayes sur un systeme reel sont en beta", () => {
    expect(beta.map((e) => e.slug).sort()).toEqual([
      "glpi",
      "harfanglab",
      "lucca",
      "mailinblack-vade",
      "scim",
      "sekoia",
      "sentinel",
      "splunk",
    ]);
    expect(presse).toMatch(/en bêta, jamais essayés sur un système réel/);
  });

  it("ne dit « prêt à l'emploi » d'aucun connecteur", () => {
    expect(presse).not.toMatch(/prêts? à l'emploi/);
  });

  it("la reponse sur les partenariats ne dit livre que ce qui l'est", () => {
    const reponse =
      /Aucun partenariat commercial signé à ce jour\.[^"]*/.exec(presse)?.[0] ??
      "";
    expect(reponse).toContain("Celui de CISO Assistant (intuitem) est livré.");
    const enBeta = /Ceux de (.*?) sont en bêta/.exec(reponse)?.[1] ?? "";
    for (const nom of ["Sekoia.io", "Lucca", "GLPI", "HarfangLab"]) {
      expect(enBeta, nom).toContain(nom);
    }
    expect(livres.map((e) => e.slug)).toContain("ciso-assistant");
  });
});

describe("le complement Outlook", () => {
  // Releve du 24 decembre 2026. Le hub le disait « livre », sa page
  // « compatible Outlook Web, Desktop, Mobile » : son volet ne pouvait pas se
  // charger. La politique de proxy.ts vaut pour toutes les pages, celles de
  // public/ comprises. Or Outlook sur le web ouvre un volet dans un cadre, et
  // le volet charge la bibliotheque de Microsoft puis son script en ligne.
  //
  // Ce test interroge proxy.ts plutot que de lire son texte. Le jour ou le
  // volet recoit sa propre politique, il ne retient plus rien : le statut se
  // rediscute alors, essai dans un Outlook reel a l'appui.
  const VOLET = "/outlook/taskpane.html";
  const politique =
    proxy(new NextRequest(`https://humanix-academie.fr${VOLET}`)).headers.get(
      "content-security-policy",
    ) ?? "";
  const directive = (nom: string) =>
    politique
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith(`${nom} `)) ?? "";
  const volet = lire("public", VOLET);
  const cadreRefuse = /'none'/.test(directive("frame-ancestors"));
  const scriptsRefuses =
    /'nonce-/.test(directive("script-src")) &&
    !/<script[^>]*\snonce=/.test(volet);
  const voletRefuse = cadreRefuse || scriptsRefuses;

  const outlook = entreesDuHub().find((e) => e.slug === "outlook");
  const page = aPlat(lire("app/integrations/outlook/page.tsx"));

  it("le test lit la politique que proxy.ts pose sur le volet", () => {
    expect(config.matcher.some((m) => new RegExp(`^${m}$`).test(VOLET))).toBe(
      true,
    );
    expect(directive("frame-ancestors")).not.toBe("");
    expect(directive("script-src")).not.toBe("");
    expect(volet).toMatch(/<script[^>]*\ssrc="https:\/\/[^"]+\/office\.js"/);
    expect(outlook, "entree « outlook » du hub").toBeDefined();
  });

  it("n'est pas dit livre tant que cette politique refuse son volet", () => {
    if (!voletRefuse) return;
    expect(outlook?.status).not.toBe("live");
    expect(page).toContain("Pas encore utilisable");
  });

  it("aucune page ne le dit livre ni compatible tant que c'est le cas", () => {
    if (!voletRefuse) return;
    const AVANT = [
      /Compatible Outlook Web, Desktop, Mobile/,
      /Plugin Outlook officiel/,
      /Add-in Outlook \+ add-on Gmail livrés/,
      /\*\*Add-in Outlook \+ add-on Gmail\*\*/,
      /add-ons Outlook et Gmail livrés/,
      /\(add-in\)[ |]+Signalement phishing 1-clic[ |]+Livré/,
    ];
    for (const fichier of [...PAGES, ...DOCUMENTS]) {
      const texte = aPlat(lire(fichier));
      for (const motif of AVANT)
        expect(texte, `${fichier} : ${motif}`).not.toMatch(motif);
    }
  });
});

describe("le format OSCAL", () => {
  // Ce qui est verifie : le document est valide au schema JSON officiel du
  // NIST (lib/oscal.test.ts en tient les regles). Aucun import dans un outil
  // tiers n'a ete essaye.
  const PROMESSES = [
    /Compatibilité instantanée/i,
    /OSCAL-aware/i,
    /compatible Eramba/i,
    /Compatible CISO Assistant, Eramba/i,
    /débloque Eramba/i,
    /Import direct CISO Assistant/i,
    /import direct dans CISO Assistant/i,
    /intégrable directement dans CISO Assistant/i,
    /directement intégrable dans CISO Assistant/i,
    /consommation directe via format OSCAL/i,
    /Format OSCAL consommable directement/i,
    /Compatible directement via format OSCAL/i,
    /en pur format OSCAL standard/i,
    /pour tout outil GRC compatible NIST/i,
  ];

  it.each([...PAGES, ...DOCUMENTS].filter((f) => /oscal/i.test(lire(f))))(
    "%s : aucune compatibilite promise avec un outil nomme",
    (fichier) => {
      const texte = aPlat(lire(fichier));
      for (const promesse of PROMESSES)
        expect(texte, String(promesse)).not.toMatch(promesse);
    },
  );

  it("le hub dit ce qui est verifie, et ce qui ne l'est pas", () => {
    const oscal = entreesDuHub().find((e) => e.slug === "oscal");
    expect(oscal?.bloc).toMatch(/valide au schéma officiel/);
    expect(oscal?.bloc).toMatch(/n'a pas été essayé/);
  });
});

describe("liens vers nos depots", () => {
  // Avant : /integrations/lucca et /integrations/splunk renvoyaient vers
  // github.com/humanix-cybersecurity/humanix-lucca-connector et
  // humanix-splunk-connector, qui n'existent pas. Les connecteurs vivent
  // dans ce depot.
  const LIEN =
    /https:\/\/github\.com\/humanix-cybersecurity\/([A-Za-z0-9._-]+)((?:\/[A-Za-z0-9._\-/]*)?)/gi;

  it("tout lien vers notre organisation designe un chemin de ce depot", () => {
    let vus = 0;
    for (const fichier of PAGES) {
      for (const m of lire(fichier).matchAll(LIEN)) {
        vus += 1;
        const [lien, depot, suite] = m;
        expect(depot.toLowerCase(), `${fichier} : ${lien}`).toBe(
          "humanix-academie",
        );
        const chemin = /^\/(?:tree|blob)\/main\/(.+)$/.exec(suite)?.[1];
        if (chemin)
          expect(
            existsSync(path.join(RACINE, chemin)),
            `${fichier} : ${lien}`,
          ).toBe(true);
      }
    }
    expect(vus).toBeGreaterThan(4);
  });

  it("les pages Lucca et Splunk menent a leur connecteur", () => {
    for (const nom of ["lucca", "splunk"])
      expect(lire("app/integrations", nom, "page.tsx")).toContain(
        `Humanix-Academie/tree/main/connectors/${nom}`,
      );
  });

  it("la page Splunk ne promet pas de reprise sur erreur que le script n'a pas", () => {
    const script = lire("connectors/splunk/humanix_splunk_connector.py");
    const page = aPlat(lire("app/integrations/splunk/page.tsx"));
    if (
      !/retry|max_retries|backoff/i.test(script.replace(/Retry plus tard/g, ""))
    )
      expect(page).not.toMatch(/\bretry\b/i);
  });

  it("le depot intuitem/risk-libraries, qui n'existe pas, n'est plus cite", () => {
    for (const fichier of [...PAGES, ...DOCUMENTS])
      expect(lire(fichier), fichier).not.toContain("intuitem/risk-libraries");
  });
});
