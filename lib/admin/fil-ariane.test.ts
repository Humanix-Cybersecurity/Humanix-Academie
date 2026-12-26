// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le fil d'Ariane de la console ne mene qu'a des pages qui existent, et les
// nomme comme le menu.
//
// Le 24 decembre 2026, trois maillons du fil menaient a une page absente :
// /admin/analytics, /admin/users et /admin/voir, des dossiers sans page. Et
// vingt-trois des trente-huit pages du menu s'y affichaient sous un autre nom
// que dans le menu, le plus souvent un morceau d'adresse : « Dpo »,
// « Conformite-rgpd », « Sso-saml ». Le fil etait calcule segment par segment,
// sans savoir quelles pages existent, et le test des liens internes ne voit
// pas une adresse calculee.
//
// Les pages sont lues ici sur le disque, sous app/admin. Trois regles :
//   1. chaque page a un nom, et chaque nom a sa page ;
//   2. chaque maillon mene a une page, un maillon par page traversee ;
//   3. une page du menu porte dans le fil le nom que lui donne le menu.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGES_HORS_MENU, filDeLaConsole } from "@/lib/admin/fil-ariane";
import { SECTIONS, SUPERADMIN_SECTIONS } from "@/lib/admin/menu";

const RACINE = process.cwd();

// --- Les pages, lues sur le disque -------------------------------------------

/** Les routes qui ont une page sous app/admin, comme "/admin/incidents/[id]". */
function routesDeLaConsole(): string[] {
  const routes: string[] = [];
  const descendre = (dossier: string, route: string) => {
    for (const nom of readdirSync(join(RACINE, dossier))) {
      const chemin = `${dossier}/${nom}`;
      if (!statSync(join(RACINE, chemin)).isDirectory()) {
        if (/^page\.(tsx?|jsx?|mdx?)$/.test(nom)) routes.push(route);
        continue;
      }
      // Un dossier prive n'est pas une route.
      if (nom.startsWith("_")) continue;
      // Emplacement parallele ou segment attrape-tout : le fil ne sait pas
      // les lire. Mieux vaut echouer ici que les compter de travers.
      if (/^@|\.\.\./.test(nom))
        throw new Error(
          `dossier que le fil d'Ariane ne sait pas lire : ${chemin}`,
        );
      // Un groupe range des pages sans rien ajouter a l'adresse.
      descendre(chemin, /^\(.*\)$/.test(nom) ? route : `${route}/${nom}`);
    }
  };
  descendre("app/admin", "/admin");
  return routes.sort();
}

const ROUTES = routesDeLaConsole();

// Une adresse reelle pour une route : un identifiant a la place des crochets.
const IDENTIFIANT = "3f2b6c1e-8a4d-4f0e-9b7a-1c2d3e4f5a6b";
const adresseDe = (route: string) => route.replace(/\[[^\]]+\]/g, IDENTIFIANT);

/** La route que sert une adresse, choisie comme le routeur la choisit. */
function routeServie(adresse: string): string | undefined {
  if (ROUTES.includes(adresse)) return adresse;
  const segments = adresse.split("/");
  return ROUTES.find((route) => {
    const r = route.split("/");
    return (
      r.length === segments.length &&
      r.every((s, i) => s.startsWith("[") || s === segments[i])
    );
  });
}

const MENU = [...SECTIONS, ...SUPERADMIN_SECTIONS].flatMap((s) => s.items);

// Tout ce que le fil a le droit d'afficher pour une page de la console.
const NOMS = new Set([
  "Console",
  ...MENU.map((page) => page.label),
  ...Object.values(PAGES_HORS_MENU),
]);

const noms = (adresse: string) => filDeLaConsole(adresse).map((m) => m.label);

// --- Les regles --------------------------------------------------------------

describe("les pages de la console, lues sur le disque", () => {
  it("le releve voit une page, une fiche et une page sous un dossier nu", () => {
    expect(ROUTES.length).toBeGreaterThan(50);
    expect(ROUTES).toContain("/admin");
    expect(ROUTES).toContain("/admin/incidents/[id]");
    expect(ROUTES).toContain("/admin/analytics/heatmap");
    expect(routeServie(`/admin/incidents/${IDENTIFIANT}`)).toBe(
      "/admin/incidents/[id]",
    );
    expect(routeServie("/admin/incidents/new")).toBe("/admin/incidents/new");
    expect(routeServie("/admin/nulle-part")).toBeUndefined();
  });

  it("le menu est lu", () => {
    expect(MENU.length).toBeGreaterThan(30);
  });
});

describe("chaque page de la console a un nom, chaque nom a sa page", () => {
  const nommees = [
    ...MENU.map((page) => page.href),
    ...Object.keys(PAGES_HORS_MENU),
  ];

  it("aucune page sans nom", () => {
    expect(ROUTES.filter((route) => !nommees.includes(route))).toEqual([]);
  });

  it("aucun nom sans page", () => {
    expect(nommees.filter((route) => !ROUTES.includes(route))).toEqual([]);
  });

  it("aucune page nommee deux fois", () => {
    expect(nommees.filter((route, i) => nommees.indexOf(route) !== i)).toEqual(
      [],
    );
  });
});

describe("chaque maillon du fil mene a une page", () => {
  it.each(ROUTES)("sur %s", (route) => {
    const adresse = adresseDe(route);
    const fil = filDeLaConsole(adresse);

    for (const maillon of fil) {
      const ou = `« ${maillon.label} » vers ${maillon.href}`;
      expect(routeServie(maillon.href), `${ou} : page absente`).toBeDefined();
      // Jamais un morceau d'adresse ni un identifiant : un nom.
      expect(NOMS.has(maillon.label), `${ou} : pas un nom`).toBe(true);
    }

    // Un maillon par page traversee, ni plus ni moins : le fil part de la
    // console et finit sur la page courante.
    const segments = adresse.split("/").filter(Boolean);
    const traversees = segments
      .map((_, i) => `/${segments.slice(0, i + 1).join("/")}`)
      .filter((prefixe) => routeServie(prefixe) !== undefined);
    expect(fil.map((maillon) => maillon.href)).toEqual(
      // A l'accueil, le fil nomme la console puis la page.
      route === "/admin" ? ["/admin", "/admin"] : traversees,
    );
  });
});

describe("une page du menu porte dans le fil le nom du menu", () => {
  it.each(MENU.map((page) => [page.href, page.label]))(
    "%s : %s",
    (href, label) => {
      expect(filDeLaConsole(href).at(-1)).toEqual({ label, href });
    },
  );
});

// --- Le fil, sur quelques adresses -------------------------------------------

describe("le fil d'Ariane de la console", () => {
  it("nomme la console, puis la page d'accueil", () => {
    expect(filDeLaConsole("/admin")).toEqual([
      { label: "Console", href: "/admin" },
      { label: "Tableau de bord", href: "/admin" },
    ]);
  });

  it("ne garde aucun maillon pour un dossier sans page", () => {
    expect(noms("/admin/analytics/heatmap")).toEqual([
      "Console",
      "Heatmap métier",
    ]);
    expect(noms("/admin/users/at-risk")).toEqual([
      "Console",
      "Collaborateurs à accompagner",
    ]);
    expect(noms(`/admin/voir/${IDENTIFIANT}`)).toEqual([
      "Console",
      "Vue en tant que",
    ]);
  });

  it("nomme une fiche au lieu d'en afficher l'identifiant", () => {
    expect(filDeLaConsole(`/admin/incidents/${IDENTIFIANT}`)).toEqual([
      { label: "Console", href: "/admin" },
      { label: "Cyber-Réflexe", href: "/admin/incidents" },
      { label: "Incident", href: `/admin/incidents/${IDENTIFIANT}` },
    ]);
    expect(noms(`/admin/phishing/${IDENTIFIANT}`)).toEqual([
      "Console",
      "Phishing",
      "Campagne",
    ]);
  });

  it("choisit la page exacte avant la fiche, comme le routeur", () => {
    expect(noms("/admin/incidents/new")).toEqual([
      "Console",
      "Cyber-Réflexe",
      "Déclarer un incident",
    ]);
    expect(noms("/admin/phishing/templates")).toEqual([
      "Console",
      "Phishing",
      "Templates email",
    ]);
  });

  it("montre telle quelle une adresse qu'aucune page ne sert", () => {
    expect(noms("/admin/inconnue")).toEqual(["Console", "inconnue"]);
    expect(noms(`/admin/inconnue/${IDENTIFIANT}`)).toEqual([
      "Console",
      "3f2b6c1e…",
    ]);
    expect(filDeLaConsole("/")).toEqual([]);
  });
});
