// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les couleurs de remplacement de app/globals.css restent la ou elles
// s'appliquent.
//
// Ces regles redonnent une couleur a des classes utilitaires de Tailwind :
// un gris plus contraste en mode clair, les surfaces sombres en mode sombre
// (bg-white, text-gray-600, text-primary-500...). Elles ont vecu dans la
// couche `components`. Sous Tailwind 4, les utilitaires sont dans la couche
// `utilities`, et une couche passe devant la precedente quelle que soit la
// specificite : aucune de ces regles ne s'appliquait plus, et rien ne le
// signalait. La feuille compile, les pages s'affichent, seules les couleurs
// manquent.
//
// Ce que ces tests gardent, lu dans la feuille elle-meme :
//   - une regle qui vise une classe utilitaire de couleur vit dans la couche
//     `utilities`, ni avant (elle ne s'appliquerait pas), ni hors de toute
//     couche (elle ecraserait jusqu'aux variantes ecrites a la main) ;
//   - le mode sombre s'y ecrit `:where(.dark)`, qui ne pese rien : le
//     remplacement vaut une classe utilitaire, il l'emporte sur la classe nue
//     par sa place et cede devant une variante `dark:` ou `hover:` ;
//   - les classes que les pages emploient sans variante sombre ont bien leur
//     remplacement.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss, { type AtRule, type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const FEUILLE = "app/globals.css";
const racine = postcss.parse(
  readFileSync(join(process.cwd(), FEUILLE), "utf8"),
  { from: FEUILLE },
);

/**
 * Une classe utilitaire de couleur de Tailwind dans un selecteur : couleur de
 * texte, de fond ou de bordure prise dans la palette (text-gray-500,
 * bg-white), ombre portee (shadow-lg), avec ou sans variante (hover\:...).
 * Les classes du produit (card, btn-primary, bg-humanix-soft) n'en sont pas.
 */
const UTILITAIRE =
  /\.(?:[a-z0-9-]+\\:)*(?:(?:text|bg|border)-(?:white|black|[a-z]+-\d{2,3})|shadow(?:-(?:sm|md|lg|xl|2xl))?)(?![\w-])/;

type Regle = {
  selecteur: string;
  couche: string;
  ligne: number;
  proprietes: string[];
};

/** La couche qui contient une regle, ou "(aucune)". */
function coucheDe(regle: Rule): string {
  for (let n = regle.parent; n && n.type !== "root"; n = n.parent) {
    if (n.type === "atrule" && (n as AtRule).name === "layer") {
      return (n as AtRule).params.trim();
    }
  }
  return "(aucune)";
}

/** Chaque selecteur de la feuille, un par un, avec sa couche. */
const SELECTEURS: Regle[] = [];
racine.walkRules((regle) => {
  const proprietes: string[] = [];
  regle.walkDecls((d) => {
    proprietes.push(d.prop);
  });
  for (const selecteur of regle.selectors) {
    SELECTEURS.push({
      selecteur: selecteur.replace(/\s+/g, " ").trim(),
      couche: coucheDe(regle),
      ligne: regle.source?.start?.line ?? 0,
      proprietes,
    });
  }
});

const REMPLACEMENTS = SELECTEURS.filter((s) => UTILITAIRE.test(s.selecteur));

const lieu = (s: Regle) => `${FEUILLE}:${s.ligne} ${s.selecteur}`;

/** Le selecteur sans ses `:where(...)`, qui ne pesent rien. */
function sansWhere(selecteur: string): string {
  let sortie = "";
  for (let i = 0; i < selecteur.length;) {
    if (selecteur.startsWith(":where(", i)) {
      let profondeur = 1;
      i += ":where(".length;
      while (i < selecteur.length && profondeur > 0) {
        if (selecteur[i] === "(") profondeur++;
        else if (selecteur[i] === ")") profondeur--;
        i++;
      }
    } else {
      sortie += selecteur[i++];
    }
  }
  return sortie;
}

describe("la feuille de style et ses couleurs de remplacement", () => {
  it("trouve des remplacements a controler", () => {
    // Garde du test lui-meme : si la lecture ne trouvait plus rien, les
    // controles suivants passeraient a vide.
    expect(REMPLACEMENTS.length).toBeGreaterThan(30);
  });

  it("garde chaque remplacement dans la couche utilities", () => {
    const ailleurs = REMPLACEMENTS.filter((s) => s.couche !== "utilities");
    expect(ailleurs.map((s) => `${lieu(s)} (couche ${s.couche})`)).toEqual([]);
  });

  it("remplace la couleur d'un fond, pas le fond entier", () => {
    // `bg-white` ne pose que background-color. Le raccourci `background`
    // effacerait en plus le motif ou le degrade pose sur le meme element.
    const fonds = REMPLACEMENTS.filter((s) =>
      /\.(?:[a-z0-9-]+\\:)*bg-/.test(s.selecteur),
    );
    expect(fonds.length).toBeGreaterThan(8);
    const raccourcis = fonds.filter((s) => s.proprietes.includes("background"));
    expect(raccourcis.map(lieu)).toEqual([]);
  });

  it("ecrit le mode sombre avec :where(.dark), qui ne pese rien", () => {
    const pesants = REMPLACEMENTS.filter((s) =>
      sansWhere(s.selecteur).includes(".dark"),
    );
    expect(pesants.map(lieu)).toEqual([]);
  });

  it("ne donne a un remplacement que le poids de sa classe", () => {
    // Un identifiant ou un nom de balise le ferait passer devant les
    // variantes ecrites a la main. Seule exception : l'ombre d'une modale,
    // qui vise [role="dialog"] en plus de sa classe.
    const lourds = REMPLACEMENTS.filter((s) => {
      const nu = sansWhere(s.selecteur).trim();
      if (nu === '[role="dialog"].shadow-2xl') return false;
      const classes = nu.match(/\.(?:\\.|[\w-])+/g) ?? [];
      const reste = nu
        .replace(/\.(?:\\.|[\w-])+/g, "")
        .replace(/:hover/g, "")
        .trim();
      return classes.length !== 1 || reste !== "";
    });
    expect(lourds.map(lieu)).toEqual([]);
  });

  it("importe Tailwind avant d'ecrire ses propres regles", () => {
    // Dans une meme couche, la derniere regle ecrite l'emporte : les
    // remplacements doivent venir apres les utilitaires que l'import genere.
    const premier = racine.nodes.find((n) => n.type !== "comment");
    expect(premier?.type).toBe("atrule");
    expect((premier as AtRule).name).toBe("import");
    expect((premier as AtRule).params).toContain("tailwindcss");
  });
});

describe("les classes remplacees en mode sombre", () => {
  const sombres = new Set(
    REMPLACEMENTS.filter((s) => s.selecteur.startsWith(":where(.dark) ")).map(
      (s) =>
        s.selecteur
          .slice(":where(.dark) ".length)
          .replace(/\\/g, "")
          .replace(/:where\(.*\)$/, ""),
    ),
  );

  // Les classes que les pages emploient sans variante sombre. En retirer une
  // rend ses textes ou ses fonds a leur couleur de mode clair, partout.
  const ATTENDUES = [
    // textes
    ".text-primary-500",
    ".text-accent-500",
    ".text-gray-100",
    ".text-gray-200",
    ".text-gray-300",
    ".text-gray-400",
    ".text-gray-500",
    ".text-gray-600",
    ".text-gray-700",
    ".text-gray-800",
    // fonds
    ".bg-white",
    ".bg-gray-50",
    ".bg-gray-100",
    ".bg-slate-950",
    ".bg-slate-900",
    ".bg-slate-800",
    ".bg-slate-700",
    ".bg-primary-50",
    ".bg-accent-50",
    // bordures
    ".border-gray-100",
    ".border-gray-200",
    ".border-gray-300",
    ".border-slate-700",
    ".border-slate-800",
    ".border-slate-900",
    // survols
    ".hover:text-primary-500:hover",
    ".hover:bg-white:hover",
    ".hover:bg-gray-50:hover",
    ".hover:bg-gray-100:hover",
    ".hover:bg-primary-50:hover",
    ".hover:bg-accent-50:hover",
  ];

  it.each(ATTENDUES)("%s a sa couleur de mode sombre", (classe) => {
    expect(sombres.has(classe)).toBe(true);
  });

  it("laisse son fond blanc a une image, un cadre ou un dessin", () => {
    // La plaque blanche d'un logo, d'un QR code ou de l'apercu d'un mail :
    // le contenu ne suit pas le mode sombre, son fond non plus.
    const blanc = REMPLACEMENTS.find((s) =>
      s.selecteur.startsWith(":where(.dark) .bg-white"),
    );
    expect(blanc?.selecteur).toBe(
      ":where(.dark) .bg-white:where(:not(img, iframe, canvas, video))",
    );
  });

  it("garde le gris plus contraste du mode clair", () => {
    const clairs = REMPLACEMENTS.filter(
      (s) => !s.selecteur.includes(".dark"),
    ).map((s) => s.selecteur);
    expect(clairs).toEqual([".text-gray-500", ".text-gray-400"]);
  });
});
