// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Cartographie menace -> saisons Humanix. Source unique, partagee par :
//   - GET /api/v1/recommend-modules  (un RSSI ou un agent MCP pose une question)
//   - POST /api/integrations/edr-trigger  (un outil de detection signale une
//     menace REELLE et on doit choisir la formation a pousser dans l'heure)
//
// Le mapping est heuristique et open source : la table peut etre auditee et
// etendue. Chaque cle est un mot-cle en minuscules ; la liste est rangee par
// pertinence decroissante, ce que le scoring exploite (10 - index).
//
// COMMENT UNE MENACE EST RECONNUE
//
//   Le texte est mis en minuscules, ses accents sont replies, puis il est
//   decoupe en mots. Une cle repond :
//     - a son nom, ecrit avec une espace, un trait ou un soulignement
//       (« spear phishing », « spear-phishing », « spear_phishing ») ;
//     - a une expression de VOCABULAIRE (« fraude au president », « mot de
//       passe ») ;
//     - au poids d'un simple indice, a un mot d'INDICES (« credential »).
//   Toujours sur des MOTS ENTIERS, l'expression la plus longue d'abord.
//
//   Jusqu'en decembre 2026 la table ne connaissait que du jargon anglais, les
//   lettres accentuees devenaient des espaces, et la correspondance se faisait
//   par morceaux de mots, dans les deux sens. « fraude au president » ne
//   rendait rien ; « mot de passe » rendait le teletravail (« mot » se lit dans
//   remote_work) ; « Vous devez mettre a jour » rendait le module des
//   developpeurs (« dev » se lit dans « devez »). La boucle fermee soumet a
//   cette table le sujet du mail piege : un texte anodin choisissait la
//   formation envoyee a de vraies personnes.
//
// POURQUOI `remediation-flash` EST DANS LA LISTE `phishing`
//
//   Cette saison (trois episodes courts) a ete ecrite precisement pour le
//   « juste apres » : quelqu'un vient de recevoir un vrai mail piege, il faut
//   une lecon de six minutes, pas une saison de six episodes. Elle est en fin
//   de liste pour ne pas bousculer les recommandations de l'API v1, et la
//   boucle fermee la PROMEUT en tete via LIVE_THREAT_PREFERRED_SLUGS.

export const THREAT_TO_MODULES: Record<string, string[]> = {
  phishing: [
    "phishing",
    "email-pro",
    "fraude-president",
    "deepfakes",
    "remediation-flash",
  ],
  spear_phishing: ["fraude-president", "phishing", "deepfakes"],
  whaling: ["fraude-president", "cyber-dirigeants"],
  vishing: ["fraude-president", "phishing"],
  smishing: ["mobile-smartphone", "phishing"],
  quishing: ["quishing", "phishing"],
  ransomware: ["ransomware", "sauvegardes", "remediation-flash"],
  malware: ["ransomware", "stockage-cloud"],
  data_breach: ["donnees-sensibles", "vie-privee-bureau", "stockage-cloud"],
  password: ["mots-de-passe"],
  credential_stuffing: ["mots-de-passe"],
  social_engineering: ["fraude-president", "phishing", "deepfakes"],
  insider_threat: ["depart-collaborateur", "donnees-sensibles"],
  cloud: ["stockage-cloud", "wifi-reseaux"],
  remote_work: ["teletravail", "wifi-reseaux", "mobile-smartphone"],
  byod: ["mobile-smartphone", "teletravail"],
  shadow_it: ["stockage-cloud", "ia-generative"],
  rgpd: ["donnees-sensibles", "dpo-quotidien", "vie-privee-bureau"],
  nis2: ["nis2-pme", "crise-cyber", "supply-chain"],
  supply_chain: ["supply-chain"],
  ai_misuse: ["ia-generative"],
  visio: ["visios-meetings"],
  meeting: ["visios-meetings"],
  social_media: ["reseaux-sociaux-pro"],
  physical_access: ["acces-physiques"],
  incident_response: ["crise-cyber", "remediation-flash"],
  hr: ["cyber-rh"],
  accounting: ["cyber-compta", "fraude-president"],
  dev: ["cyber-dev"],
  crypto: ["crypto-actifs"],
  sextortion: ["crypto-actifs"],
};

// Saisons a promouvoir en tete quand la menace est REELLE et vient d'arriver.
// La boucle fermee veut la lecon la plus courte et la plus directement liee
// a ce qui vient de se passer, pas la plus complete.
export const LIVE_THREAT_PREFERRED_SLUGS = ["remediation-flash"] as const;

// ---------------------------------------------------------------------------
// VOCABULAIRE : ce que les gens ecrivent, range sous la cle qu'ils visent.
//
// Une entree vaut le nom de la cle : meme poids, meme liste de saisons. On
// l'ecrit comme on l'ecrirait dans un courriel, accents compris ; la casse,
// les accents, les traits d'union, le pluriel regulier et les petits mots
// (de, du, au, a la, d'un...) sont ignores a la comparaison. « mot de passe »
// couvre donc « Mots de passe », « mot-de-passe » et « mots de passe ».
//
// POUR AJOUTER UNE ENTREE
//   - viser une cle qui existe ; aucune liste de saisons ne se duplique ici ;
//   - preferer une expression a un mot seul quand le mot seul est banal
//     (« fournisseur compromis » plutot que « fournisseur ») : le sujet d'un
//     mail piege passe par cette table, et un mot courant y choisirait la
//     formation ;
//   - lib/threat-modules.test.ts verifie que chaque entree rend bien la
//     liste de sa cle.
// ---------------------------------------------------------------------------
export const VOCABULAIRE: Record<string, string[]> = {
  phishing: [
    "hameçonnage",
    "filoutage",
    "courriel frauduleux",
    "courriel malveillant",
    "courriel piégé",
    "faux courriel",
    "mail frauduleux",
    "mail malveillant",
    "mail piégé",
    "faux mail",
    "e-mail frauduleux",
    "e-mail malveillant",
    "email frauduleux",
    "email malveillant",
    "lien frauduleux",
    "lien malveillant",
    "lien piégé",
    "pièce jointe piégée",
    "pièce jointe malveillante",
    "faux site",
    "site frauduleux",
    "faux support technique",
    "scam",
  ],
  spear_phishing: ["hameçonnage ciblé", "harponnage", "spearphishing"],
  whaling: [
    "fraude au président",
    "arnaque au président",
    "faux président",
    "fraude au dirigeant",
    "arnaque au dirigeant",
    "faux dirigeant",
    "usurpation du dirigeant",
    "usurpation d'identité du dirigeant",
    "faux ordre de virement",
    "fovi",
    "fraude au virement",
    "faux virement",
    "virement frauduleux",
    "ceo fraud",
    "business email compromise",
    "bec",
  ],
  vishing: [
    "hameçonnage vocal",
    "hameçonnage téléphonique",
    "phishing vocal",
    "appel frauduleux",
    "faux appel",
    "arnaque téléphonique",
    "faux conseiller",
    "faux conseiller bancaire",
  ],
  smishing: [
    "hameçonnage par sms",
    "phishing par sms",
    "sms frauduleux",
    "sms piégé",
    "faux sms",
    "texto frauduleux",
  ],
  quishing: [
    "qr code",
    "qrcode",
    "code qr",
    "hameçonnage par qr code",
    "phishing par qr code",
  ],
  ransomware: [
    "rançongiciel",
    "rançon",
    "fichiers chiffrés",
    "cryptolocker",
    "cryptovirus",
  ],
  malware: [
    "logiciel malveillant",
    "programme malveillant",
    "code malveillant",
    "maliciel",
    "virus",
    "cheval de troie",
    "trojan",
  ],
  data_breach: [
    "fuite de données",
    "violation de données",
    "vol de données",
    "données volées",
    "exfiltration de données",
  ],
  password: [
    "mot de passe",
    "identifiants volés",
    "vol d'identifiants",
    "compte piraté",
    "piratage de compte",
    "double authentification",
    "authentification multifacteur",
    "mfa",
    "2fa",
  ],
  credential_stuffing: ["bourrage d'identifiants"],
  social_engineering: [
    "ingénierie sociale",
    "usurpation d'identité",
    "deepfake",
    "hypertrucage",
    "voix clonée",
    "clonage de voix",
  ],
  insider_threat: [
    "menace interne",
    "malveillance interne",
    "départ d'un collaborateur",
    "départ d'une collaboratrice",
    "départ d'un salarié",
    "départ d'une salariée",
  ],
  cloud: ["stockage en ligne", "partage de fichiers", "clé usb", "usb"],
  remote_work: [
    "télétravail",
    "travail à distance",
    "nomadisme",
    "wifi public",
    "wi-fi public",
  ],
  byod: [
    "téléphone personnel",
    "ordinateur personnel",
    "appareil personnel",
    "équipement personnel",
    "matériel personnel",
  ],
  shadow_it: [
    "informatique fantôme",
    "outil non autorisé",
    "logiciel non autorisé",
    "application non autorisée",
  ],
  rgpd: [
    "données personnelles",
    "données à caractère personnel",
    "données sensibles",
    "vie privée",
    "cnil",
    "dpo",
    "gdpr",
  ],
  nis2: ["nis 2", "directive nis"],
  supply_chain: [
    "chaîne d'approvisionnement",
    "sous-traitant",
    "prestataire compromis",
    "fournisseur compromis",
    "risque fournisseur",
  ],
  ai_misuse: ["intelligence artificielle", "ia générative", "ia", "chatgpt"],
  visio: ["visioconférence", "visio-conférence"],
  meeting: ["réunion en ligne", "réunion à distance"],
  social_media: ["réseaux sociaux", "réseau social"],
  physical_access: [
    "accès physique",
    "intrusion physique",
    "talonnage",
    "tailgating",
  ],
  incident_response: [
    "gestion de crise",
    "cellule de crise",
    "crise cyber",
    "réponse à incident",
  ],
  hr: ["ressources humaines", "rh"],
  accounting: [
    "comptabilité",
    "comptable",
    "compta",
    "fausse facture",
    "faux fournisseur",
    "changement de rib",
    "faux rib",
    "fraude au rib",
  ],
  dev: ["développeur", "développeuse", "développement logiciel", "code source"],
  crypto: ["cryptomonnaie", "crypto-monnaie", "crypto-actif", "bitcoin"],
  sextortion: ["sextorsion", "chantage à la webcam", "chantage sexuel"],
};

// Mots qui, seuls, suffisent a designer une cle composee, au poids d'un
// indice (5 au lieu de 10). Les autres mots de ces cles (data, threat, work,
// access, social, media...) sont trop courants pour designer une menace :
// « threat detected » n'est pas une menace interne.
export const INDICES: Record<string, string> = {
  spear: "spear_phishing",
  breach: "data_breach",
  credential: "credential_stuffing",
  stuffing: "credential_stuffing",
  insider: "insider_threat",
  remote: "remote_work",
  supply: "supply_chain",
  misuse: "ai_misuse",
  physical: "physical_access",
};

// Petits mots sautes a la comparaison : « fraude au president » et « fraude
// du president » sont la meme expression.
const MOTS_VIDES = new Set([
  "a",
  "au",
  "aux",
  "d",
  "de",
  "des",
  "du",
  "en",
  "l",
  "la",
  "le",
  "les",
  "par",
  "un",
  "une",
]);

/** Minuscules, accents replies ; tout autre signe devient une espace. */
function normaliser(texte: string): string {
  return texte
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9_ -]/g, " ");
}

/** Jetons lisibles de la requete : ce que la route rend dans `query_tokens`. */
export function tokenize(query: string): string[] {
  return normaliser(query)
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

/** Le pluriel regulier tombe : « rancongiciels » se compare a « rancongiciel ». */
function singulier(mot: string): string {
  return mot.length >= 4 && /[sx]$/.test(mot) ? mot.slice(0, -1) : mot;
}

/**
 * Les mots a comparer, dans l'ordre : traits et soulignements separent les
 * mots, les petits mots sautent, le pluriel tombe.
 */
function motsUtiles(texte: string): string[] {
  return normaliser(texte)
    .split(/[\s_-]+/)
    .filter((mot) => mot.length > 0 && !MOTS_VIDES.has(mot))
    .map(singulier);
}

type Expression = { mots: string[]; cle: string };

// Les expressions reconnues, rangees par premier mot, la plus longue d'abord :
// « hameconnage cible » doit etre essayee avant « hameconnage ».
const EXPRESSIONS: Map<string, Expression[]> = (() => {
  const parPremierMot = new Map<string, Expression[]>();
  const ajouter = (texte: string, cle: string) => {
    const mots = motsUtiles(texte);
    if (mots.length === 0 || !THREAT_TO_MODULES[cle]) return;
    const liste = parPremierMot.get(mots[0]) ?? [];
    liste.push({ mots, cle });
    parPremierMot.set(mots[0], liste);
  };
  for (const cle of Object.keys(THREAT_TO_MODULES)) ajouter(cle, cle);
  for (const [cle, expressions] of Object.entries(VOCABULAIRE)) {
    for (const expression of expressions) ajouter(expression, cle);
  }
  for (const liste of parPremierMot.values()) {
    liste.sort((a, b) => b.mots.length - a.mots.length);
  }
  return parPremierMot;
})();

/**
 * Les cles que le texte designe : nommees (par leur nom ou par le
 * vocabulaire) ou seulement suggerees par un indice. Chaque cle compte une
 * fois, meme citee trois fois.
 */
function reperer(query: string): { nommees: string[]; suggerees: string[] } {
  const mots = motsUtiles(query);
  const nommees: string[] = [];
  const suggerees: string[] = [];
  let i = 0;
  while (i < mots.length) {
    const expression = (EXPRESSIONS.get(mots[i]) ?? []).find((e) =>
      e.mots.every((mot, k) => mots[i + k] === mot),
    );
    if (expression) {
      if (!nommees.includes(expression.cle)) nommees.push(expression.cle);
      i += expression.mots.length;
      continue;
    }
    const indice = INDICES[mots[i]];
    if (indice && THREAT_TO_MODULES[indice] && !suggerees.includes(indice)) {
      suggerees.push(indice);
    }
    i += 1;
  }
  return {
    nommees,
    suggerees: suggerees.filter((cle) => !nommees.includes(cle)),
  };
}

export function scoreSlugForThreat(query: string): Map<string, number> {
  const { nommees, suggerees } = reperer(query);
  const scores = new Map<string, number>();
  const compter = (cle: string, poids: number) => {
    THREAT_TO_MODULES[cle].forEach((slug, i) => {
      scores.set(slug, (scores.get(slug) ?? 0) + (poids - i));
    });
  };
  for (const cle of nommees) compter(cle, 10);
  for (const cle of suggerees) compter(cle, 5);
  return scores;
}

/** Slugs de saisons classes par pertinence decroissante. Vide si rien ne matche. */
export function rankSaisonSlugsForThreat(query: string): string[] {
  return Array.from(scoreSlugForThreat(query).entries())
    .sort((a, b) => b[1] - a[1])
    .map(([slug]) => slug);
}

/**
 * Variante pour une menace REELLE qui vient d'arriver : meme classement,
 * mais les saisons « juste apres » remontent en tete SI elles ont matche.
 * On ne les impose pas : une menace « byod » ne doit pas recevoir
 * remediation-flash juste parce qu'elle est preferee.
 */
export function rankSaisonSlugsForLiveThreat(query: string): string[] {
  const ranked = rankSaisonSlugsForThreat(query);
  const preferred = ranked.filter((s) =>
    (LIVE_THREAT_PREFERRED_SLUGS as readonly string[]).includes(s),
  );
  const rest = ranked.filter((s) => !preferred.includes(s));
  return [...preferred, ...rest];
}
