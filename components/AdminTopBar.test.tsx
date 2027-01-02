// SPDX-License-Identifier: AGPL-3.0-or-later
// Le fil d'Ariane de la console, tel que la barre superieure le rend : chaque
// maillon a sa propre cle, et seule la page courante n'est pas un lien.
//
// Sur /admin, le fil affiche « Console / Tableau de bord » et ses deux
// maillons menent a la meme adresse. Avec le href pour seule cle, React
// recevait deux enfants de meme cle et l'ecrivait dans la console du
// navigateur a chaque rendu du tableau de bord.
//
// Le rendu serveur ne signale pas une cle en double, seul le navigateur le
// fait : ce test lit donc les cles dans l'arbre que rend le composant, et
// verifie a part ce que le fil affiche. Le choix des maillons et de leurs
// noms, lui, est tenu par lib/admin/fil-ariane.test.ts.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AdminTopBar from "@/components/AdminTopBar";

// Hors de Next : le chemin courant est fourni par le test, <Link> devient un
// simple lien, et la palette de commandes n'est pas le sujet.
let chemin = "/admin";
vi.mock("next/navigation", () => ({ usePathname: () => chemin }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: (p: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { href: p.href }, p.children),
  };
});
vi.mock("@/components/admin/AdminSearchBox", () => ({
  AdminSearchTrigger: () => null,
}));

type Enfants = { children?: ReactNode };

/**
 * Les groupes de freres de l'arbre rendu, composants deplies. React compare
 * les cles a l'interieur d'un meme tableau d'enfants, jamais d'un tableau a
 * l'autre : chaque tableau rencontre donne un groupe.
 *
 * Les composants sont appeles comme de simples fonctions. Cela tient tant
 * que la barre ne garde aucun etat React : le seul hook, usePathname, est
 * remplace plus haut.
 */
function fratries(
  noeud: ReactNode,
  sortie: ReactElement[][] = [],
): ReactElement[][] {
  if (Array.isArray(noeud)) {
    sortie.push(noeud.filter((n): n is ReactElement => isValidElement(n)));
    for (const enfant of noeud) fratries(enfant, sortie);
  } else if (isValidElement<Enfants>(noeud)) {
    if (typeof noeud.type === "function") {
      const composant = noeud.type as (props: Enfants) => ReactNode;
      fratries(composant(noeud.props), sortie);
    } else {
      fratries(noeud.props.children, sortie);
    }
  }
  return sortie;
}

/** Les cles ecrites a la main, groupe par groupe, pour un chemin donne. */
function clesPosees(pour: string): string[][] {
  chemin = pour;
  return fratries(AdminTopBar({}))
    .map((freres) =>
      freres.map((f) => f.key).filter((cle): cle is string => cle !== null),
    )
    .filter((cles) => cles.length > 0);
}

/** Le fil tel qu'il s'affiche : texte de chaque maillon, et son lien. */
function filAffiche(pour: string): { texte: string; href: string | null }[] {
  chemin = pour;
  const html = renderToStaticMarkup(<AdminTopBar />);
  const fil = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
  const maillon =
    /<a href="([^"]*)">([^<]*)<\/a>|<span class="font-semibold[^"]*">([^<]*)<\/span>/g;
  return [...fil.matchAll(maillon)].map(([, href, lie, courant]) => ({
    texte: lie ?? courant,
    href: href ?? null,
  }));
}

const CHEMINS = [
  // Le cas d'origine : deux maillons pour une seule adresse.
  "/admin",
  "/admin/utilisateurs",
  "/admin/phishing/personalize",
  // Une fiche : le dernier segment est un identifiant.
  "/admin/incidents/3f2b6c1e-8a4d-4f0e-9b7a-1c2d3e4f5a6b",
  // Une page sous un dossier sans page : le dossier ne donne pas de maillon.
  "/admin/analytics/heatmap",
  // Une adresse qu'aucune page ne sert.
  "/admin/inconnue",
];

describe("le fil d'Ariane de la console", () => {
  it.each(CHEMINS)("donne une cle a part a chaque maillon de %s", (pour) => {
    const groupes = clesPosees(pour);
    // Garde du test lui-meme : sans cle lue, le controle passerait a vide.
    expect(groupes.flat().length).toBeGreaterThanOrEqual(2);
    for (const cles of groupes) {
      expect([...new Set(cles)]).toEqual(cles);
    }
  });

  it("affiche sur /admin la console puis le tableau de bord, sans lien sur le dernier", () => {
    expect(filAffiche("/admin")).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Tableau de bord", href: null },
    ]);
  });

  it("garde un lien vers chaque niveau au-dessus de la page courante", () => {
    expect(filAffiche("/admin/phishing/personalize")).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Phishing", href: "/admin/phishing" },
      { texte: "Personnaliser", href: null },
    ]);
  });

  it("nomme une fiche et une page du menu, sans morceau d'adresse", () => {
    expect(
      filAffiche("/admin/incidents/3f2b6c1e-8a4d-4f0e-9b7a-1c2d3e4f5a6b"),
    ).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Cyber-Réflexe", href: "/admin/incidents" },
      { texte: "Incident", href: null },
    ]);
    expect(filAffiche("/admin/exposition")).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Veille exposition", href: null },
    ]);
  });

  it("ne lie pas un dossier sans page", () => {
    expect(filAffiche("/admin/analytics/heatmap")).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Heatmap métier", href: null },
    ]);
    expect(filAffiche("/admin/users/at-risk")).toEqual([
      { texte: "Console", href: "/admin" },
      { texte: "Collaborateurs à accompagner", href: null },
    ]);
  });
});
