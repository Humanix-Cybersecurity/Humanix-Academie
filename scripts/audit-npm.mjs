// SPDX-License-Identifier: AGPL-3.0-or-later
//
// `npm audit` avec acceptations de risque DATEES.
//
// POURQUOI CE SCRIPT
//
//   `npm audit` n'a aucun mecanisme d'exception. Face a un avis sans
//   correctif amont, il ne reste que trois choix : laisser le pipeline
//   rouge, retirer l'audit, ou baisser le seuil. Les trois finissent
//   pareil -- un controle qu'on n'ecoute plus.
//
//   Trivy, lui, sait le faire, et le depot porte deja ses acceptations
//   datees dans `.trivyignore.yaml`. Ce script lit LE MEME FICHIER : une
//   acceptation se decide a un seul endroit, et les deux scanners disent
//   la meme chose.
//
// CE QUI REND L'EXCEPTION SURE
//
//   Elle expire. Passe `expired_at`, ce script echoue MEME SI L'AVIS A
//   DISPARU -- il faut alors venir retirer l'entree a la main. Une
//   acceptation oubliee devient donc bruyante, jamais silencieuse.
//
// CE QU'UN VERT VEUT DIRE
//
//   npm a rendu un RAPPORT d'audit, sur des dependances, et ce rapport ne
//   contient aucun avis HIGH/CRITICAL non accepte. Rien d'autre ne donne
//   le ✓.
//
//   `npm audit` sort en code non nul dans deux cas a ne pas confondre : il
//   a trouve quelque chose (le rapport est sur stdout), ou il n'a PAS PU
//   auditer -- registre injoignable, verrou absent. Dans ce second cas
//   stdout porte un JSON d'erreur, sans `vulnerabilities`. Jusqu'au 30
//   novembre 2026 ce JSON etait lu comme un rapport vide : le controle
//   exige de toutes les PR finissait vert sans avoir rien audite.
//
// Usage : node scripts/audit-npm.mjs [--prefix <dir>] [--omit-dev]
//
// Codes de sortie : 0 rien a signaler ; 1 avis non accepte, ou acceptation
// perimee ; 2 AUDIT NON FAIT (pas de rapport : ce n'est pas un resultat).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const prefix = args.includes("--prefix")
  ? args[args.indexOf("--prefix") + 1]
  : null;
const omitDev = args.includes("--omit-dev");

/**
 * Lit les acceptations depuis .trivyignore.yaml.
 *
 * Analyse volontairement minimale, sans dependance : le job planifie
 * n'installe pas node_modules, donc pas de parseur YAML disponible. Le
 * format lu est celui, plat et stable, que nous ecrivons nous-memes.
 */
function lireAcceptations() {
  let brut;
  try {
    brut = readFileSync(
      new URL("../.trivyignore.yaml", import.meta.url),
      "utf8",
    );
  } catch {
    return [];
  }
  const acceptations = [];
  let courante = null;
  for (const ligne of brut.split("\n")) {
    const sansCommentaire = ligne.replace(/\s+#.*$/, "");
    const id = sansCommentaire.match(/^\s*-\s*id:\s*(\S+)/);
    if (id) {
      if (courante) acceptations.push(courante);
      courante = { ids: [id[1]] };
      continue;
    }
    if (!courante) continue;
    const ghsa = sansCommentaire.match(/^\s*ghsa:\s*(\S+)/);
    if (ghsa) courante.ids.push(ghsa[1]);
    const exp = sansCommentaire.match(/^\s*expired_at:\s*(\S+)/);
    if (exp) courante.expire = exp[1];
  }
  if (courante) acceptations.push(courante);
  return acceptations.filter((a) => a.expire);
}

/**
 * Ce qui distingue un rapport d'audit du JSON d'erreur de npm.
 *
 * Releve sur npm 11 : un rapport porte `vulnerabilities` (un objet, vide
 * quand tout va bien) et `metadata.dependencies.total` ; une erreur porte
 * `error`, parfois `message`, et rien de cela.
 */
function estUnRapport(lu) {
  return (
    lu !== null &&
    typeof lu === "object" &&
    !("error" in lu) &&
    lu.vulnerabilities !== null &&
    typeof lu.vulnerabilities === "object" &&
    !Array.isArray(lu.vulnerabilities) &&
    typeof lu.metadata?.dependencies?.total === "number"
  );
}

/** Ce que npm dit de son echec, quand il en dit quelque chose. */
function raisonDeNpm(lu) {
  const erreur = lu?.error;
  const morceaux = [erreur?.code, erreur?.summary, lu?.message, erreur?.detail]
    .filter((m) => typeof m === "string" && m.trim() !== "")
    .map((m) => m.trim().replace(/\s*\n\s*/g, " "));
  return morceaux.length > 0
    ? morceaux.join(" -- ")
    : "npm n'a rendu ni rapport ni message d'erreur";
}

/** Lance `npm audit` : rend son rapport, ou la raison de son absence. */
function tenterAudit() {
  const argv = ["audit", "--json", "--audit-level=high"];
  if (omitDev) argv.push("--omit=dev");
  if (prefix) argv.push("--prefix", prefix);
  let sortie;
  try {
    sortie = execFileSync("npm", argv, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    // `npm audit` sort en code non nul DES QU'il trouve quelque chose : ce
    // n'est pas une erreur, c'est son resultat, et le rapport est sur
    // stdout. Il sort AUSSI en code non nul quand il n'a pas pu auditer :
    // c'est la forme de ce qu'il a ecrit qui tranche, plus bas.
    if (typeof e.stdout !== "string") {
      return { raison: `npm n'a pas pu etre lance (${e.code ?? e.message})` };
    }
    sortie = e.stdout;
  }
  if (sortie.trim() === "") {
    return { raison: "npm audit n'a rien ecrit sur sa sortie" };
  }
  let lu;
  try {
    lu = JSON.parse(sortie);
  } catch {
    return { raison: "la sortie de npm audit n'est pas du JSON" };
  }
  if (!estUnRapport(lu)) return { raison: raisonDeNpm(lu) };
  if (lu.metadata.dependencies.total === 0) {
    return { raison: "le rapport ne porte sur aucune dependance" };
  }
  return { rapport: lu };
}

/**
 * Le rapport d'audit, ou l'arret en code 2.
 *
 * Pas de rapport, pas de verdict : on ne conclut ni "rien trouve" ni
 * "vulnerable", on dit que l'audit n'a pas eu lieu.
 */
function auditJson() {
  const { rapport: obtenu, raison } = tenterAudit();
  if (obtenu) return obtenu;
  console.error(
    `\n✗ AUDIT ${cible}NON FAIT : npm audit n'a pas rendu de rapport.\n`,
  );
  console.error(`   ${raison}`);
  console.error(
    "\n  Ce n'est pas un resultat : rien n'a ete verifie. Relancer ; si l'echec\n  persiste, lire ce que npm a ecrit ci-dessus.\n",
  );
  process.exit(2);
}

const aujourdhui = new Date().toISOString().slice(0, 10);
const acceptations = lireAcceptations();
const cible = prefix ? `${prefix} ` : "";

// Une acceptation perimee fait echouer, meme si l'avis a disparu. C'est
// tout l'interet : elle force une re-revue au lieu de dormir.
const perimees = acceptations.filter((a) => a.expire < aujourdhui);
if (perimees.length > 0) {
  console.error(
    `\n✗ ${perimees.length} acceptation(s) de risque PERIMEE(S) dans .trivyignore.yaml :\n`,
  );
  for (const a of perimees)
    console.error(`   ${a.ids.join(" / ")}  expiree le ${a.expire}`);
  console.error(
    "\n  Re-examiner puis retirer l'entree, ou reporter la date en le justifiant.\n",
  );
  process.exit(1);
}

const valides = new Set(acceptations.flatMap((a) => a.ids));
const rapport = auditJson();
const vulns = Object.values(rapport.vulnerabilities ?? {}).filter(
  (v) => v.severity === "high" || v.severity === "critical",
);

// `npm audit` signale AUSSI les paquets touches PAR RICOCHET, et leur `via`
// pointe alors par NOM vers le fautif au lieu de porter l'avis :
//
//   deepmerge-ts    via: [ { url: ".../GHSA-ggr8-..." } ]   <- l'avis
//   @prisma/config  via: [ "deepmerge-ts" ]                 <- un renvoi
//   prisma          via: [ "@prisma/config" ]               <- un renvoi
//
// Sans remonter ces renvois, les deux derniers passeraient pour non
// couverts et l'acceptation ne servirait a rien.
const parNom = Object.fromEntries(
  Object.values(rapport.vulnerabilities ?? {}).map((v) => [v.name, v]),
);

function identifiantsDe(vuln, vus = new Set()) {
  if (!vuln || vus.has(vuln.name)) return [];
  vus.add(vuln.name);
  const trouves = [];
  for (const via of vuln.via ?? []) {
    if (typeof via === "string") {
      trouves.push(...identifiantsDe(parNom[via], vus));
    } else {
      trouves.push(
        ...(via.url?.match(/GHSA-[a-z0-9-]+/i) ?? []),
        ...(via.cve ?? []),
      );
    }
  }
  return trouves;
}

const restantes = [];
const acceptees = [];
for (const v of vulns) {
  const identifiants = [...new Set(identifiantsDe(v))];
  // Couverte seulement si TOUS ses avis sont acceptes : un paquet touche par
  // deux avis dont un seul est accepte doit rester bloquant.
  const couverte =
    identifiants.length > 0 && identifiants.every((id) => valides.has(id));
  (couverte ? acceptees : restantes).push({
    nom: v.name,
    severite: v.severity,
    identifiants,
  });
}

for (const a of acceptees) {
  console.log(
    `  ○ ${a.nom} (${a.severite}) — acceptation datee : ${a.identifiants.join(", ")}`,
  );
}

if (restantes.length > 0) {
  console.error(
    `\n✗ ${restantes.length} vulnerabilite(s) ${cible}HIGH/CRITICAL sans acceptation :\n`,
  );
  for (const r of restantes)
    console.error(`   ${r.nom} (${r.severite})  ${r.identifiants.join(", ")}`);
  console.error(
    "\n  `npm audit` pour le detail. Corriger, ou documenter dans .trivyignore.yaml avec une date.\n",
  );
  process.exit(1);
}

console.log(
  `✓ Aucune vulnerabilite ${cible}HIGH/CRITICAL non acceptee (${rapport.metadata.dependencies.total} dependances auditees).`,
);
