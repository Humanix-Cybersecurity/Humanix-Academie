// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Outils de test : une adresse du service mene-t-elle quelque part ?
//
// Deux fois deja une adresse ecrite dans le code ne menait nulle part : le
// lien `import-ap` du document OSCAL (une route qui n'a jamais existe), puis
// deux preuves de l'export de conformite (`/registre-traitements` et `/dpa`,
// 404 en production). Ces adresses sont des chaines : ni le compilateur ni le
// lint ne les suivent. Les tests qui les verifient passent par ici.
//
// Ce n'est pas un fichier de test (pas de suffixe .test.ts) : il ne contient
// que des fonctions de lecture du depot.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

/** Le fichier de `app/` qui sert `chemin` (page ou route), ou null. */
export function fichierServant(chemin: string): string | null {
  const segments = chemin
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean);
  const chercher = (dossier: string, reste: string[]): string | null => {
    if (reste.length === 0) {
      for (const f of ["page.tsx", "route.ts"]) {
        const candidat = path.join(dossier, f);
        if (existsSync(candidat)) return candidat;
      }
      return null;
    }
    if (!existsSync(dossier)) return null;
    const [tete, ...suite] = reste;
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const sous = path.join(dossier, e.name);
      let trouve: string | null = null;
      if (e.name === tete) trouve = chercher(sous, suite);
      // Groupe de routes : n'apparait pas dans l'adresse.
      else if (/^\(.*\)$/.test(e.name)) trouve = chercher(sous, reste);
      // Segment dynamique : accepte n'importe quelle valeur.
      else if (/^\[[^.\]]+\]$/.test(e.name)) trouve = chercher(sous, suite);
      if (trouve) return trouve;
    }
    return null;
  };
  return chercher(path.join(RACINE, "app"), segments);
}

/** Vrai si `chemin` est servi par une page ou une route de `app/`. */
export function estServi(chemin: string): boolean {
  return fichierServant(chemin) !== null;
}

/**
 * Vrai si la page qui sert `chemin` porte l'ancre `ancre` : un attribut
 * `id="ancre"` dans son fichier. Une ancre absente ne fait pas une erreur
 * 404, le navigateur s'arrete en haut de la page : seul un test la voit.
 */
export function ancreExiste(chemin: string, ancre: string): boolean {
  const fichier = fichierServant(chemin);
  if (!fichier) return false;
  const source = readFileSync(fichier, "utf8");
  return new RegExp(`\\bid=["'{\`]+${ancre}["'}\`]`).test(source);
}

/** Toutes les valeurs des proprietes `href` d'un objet, ou qu'elles soient. */
export function liens(valeur: unknown, trouves: string[] = []): string[] {
  if (Array.isArray(valeur)) for (const v of valeur) liens(v, trouves);
  else if (valeur && typeof valeur === "object")
    for (const [cle, v] of Object.entries(valeur)) {
      if (cle === "href" && typeof v === "string") trouves.push(v);
      else liens(v, trouves);
    }
  return trouves;
}

/** Fichiers source (.ts, .tsx, hors tests) sous les dossiers donnes. */
export function sources(...dossiers: string[]): string[] {
  const trouves: string[] = [];
  const marcher = (dossier: string) => {
    if (!existsSync(dossier)) return;
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const chemin = path.join(dossier, e.name);
      if (e.isDirectory()) marcher(chemin);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
        trouves.push(chemin);
    }
  };
  for (const d of dossiers) marcher(path.join(RACINE, d));
  return trouves;
}
