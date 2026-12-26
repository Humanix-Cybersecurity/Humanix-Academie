// SPDX-License-Identifier: AGPL-3.0-or-later
// Personnes remerciees pour un signalement de securite.
//
// POURQUOI CE MODULE EXISTE
//
//   La politique de divulgation promet un credit public a trois endroits :
//   la section « Hall of Fame » de SECURITY.md, la page /securite et la page
//   /securite/rapport-audit. SECURITY.md promet aussi une mention dans le
//   journal de la version corrigee. Quatre textes a tenir ensemble a la main,
//   c'est un oubli assure : les deux pages lisent cette liste, et le test
//   voisin refuse qu'une entree manque dans SECURITY.md ou dans CHANGELOG.md.
//
// AJOUTER UNE ENTREE
//
//   Seulement avec l'accord de la personne, sous le nom qu'elle a choisi, et
//   une fois l'avis de securite publie : avant, la ligne dirait ce que l'avis
//   ne dit pas encore.

export const DEPOT =
  "https://github.com/Humanix-Cybersecurity/Humanix-Academie";

/** Les quatre niveaux d'un avis de securite GitHub. */
export const GRAVITES = ["critique", "élevée", "moyenne", "faible"] as const;
export type Gravite = (typeof GRAVITES)[number];

export type Remerciement = {
  /** Jour de publication de l'avis, AAAA-MM-JJ. */
  date: string;
  /** Nom sous lequel la personne a demande a etre citee. */
  nom: string;
  /** Page publique que la personne a donnee pour son nom, s'il y en a une. */
  lien?: string;
  /** Ce qui a ete corrige, en une ligne, sans point final. */
  sujet: string;
  gravite: Gravite;
  /** Identifiant de l'avis de securite du depot. */
  avis: string;
  /** Premiere version corrigee. */
  version: string;
};

/** Du plus recent au plus ancien. */
export const REMERCIEMENTS: readonly Remerciement[] = [
  {
    date: "2026-12-26",
    nom: "Ahmad Mubarak Alanazi",
    lien: "https://0x4161.github.io/",
    sujet: "Rôle de l'espace quitté conservé après le rattachement d'un compte",
    gravite: "élevée",
    avis: "GHSA-3w49-4mmv-h797",
    version: "1.22.2",
  },
];

/** La page publique d'un avis de securite du depot. */
export function lienAvis(avis: string): string {
  return `${DEPOT}/security/advisories/${avis}`;
}
