// SPDX-License-Identifier: AGPL-3.0-or-later
// Cyber-météo France - indicateur Humanix fondé sur les ALERTES du CERT-FR.
// CE N'EST PAS un niveau d'alerte officiel.
//
// Le CERT-FR publie deux flux distincts : les alertes (une quinzaine à une
// vingtaine par an : 15 numérotées en 2024, 22 au 10 décembre 2026) et les
// avis (plusieurs dizaines par semaine). Le NIVEAU ne compte que les
// alertes. Les avis sont affichés à côté, pour information, et ne pèsent
// pas dans le niveau : les additionner donnait un rouge permanent.
//
// SOURCE : flux RSS du CERT-FR (cert.ssi.gouv.fr).
// Cache disque 1h pour éviter de marteler le flux et tenir la latence
// d'affichage < 50ms en steady state.
//
// PHILOSOPHIE : on ne fait PAS de prédiction, on compte ce qui est publié.
// Le niveau invite à lire les alertes, il ne dit rien à lui seul de la
// gravité : aucune consigne de crise ne doit en découler.
//
// SOUVERAIN : flux .gouv.fr, parsing local, aucune donnée envoyée hors UE.

import fs from "node:fs/promises";
import path from "node:path";

// Source officielle CERT-FR (alertes + avis)
const FEED_ALERTES = "https://www.cert.ssi.gouv.fr/alerte/feed/";
const FEED_AVIS = "https://www.cert.ssi.gouv.fr/avis/feed/";

const CACHE_DIR = path.join(process.cwd(), ".meteo-cache");
const CACHE_FILE = path.join(CACHE_DIR, "feed.json");
const CACHE_TTL_MS = 60 * 60 * 1000; // 1h

export type AlertLevel = "vert" | "jaune" | "orange" | "rouge";

export type CyberMeteo = {
  level: AlertLevel;
  label: string;
  emoji: string;
  // Court résumé en 1 phrase pour le bandeau home
  summary: string;
  // Détail : les alertes de la semaine d'abord, puis les derniers avis
  topAlerts: { title: string; date: string; url: string }[];
  // Alertes seules : ce sont elles qui fixent le niveau
  alertsLast7d: number;
  alertsLast24h: number;
  // Avis sur 7 jours, pour information. Absent d'un cache écrit avant ce
  // champ. `advisoriesTruncated` : le flux, plafonné, ne remonte pas jusqu'à
  // 7 jours, le nombre réel est donc supérieur ou égal.
  advisoriesLast7d?: number;
  advisoriesTruncated?: boolean;
  // Quand la météo a été calculée
  computedAt: string;
};

const LEVEL_META: Record<AlertLevel, { label: string; emoji: string }> = {
  vert: { label: "Calme", emoji: "🟢" },
  jaune: { label: "Vigilance", emoji: "🟡" },
  orange: { label: "Élevée", emoji: "🟠" },
  rouge: { label: "Très élevée", emoji: "🔴" },
};

export type FeedItem = {
  title: string;
  date: string;
  url: string;
  kind: "alerte" | "avis";
};

/**
 * Récupère la météo cyber. Cache disque 1h, fallback gracieux si
 * cert-fr est down ou réseau coupé : on retourne le dernier cache
 * (même périmé) plutôt que de planter.
 */
export async function getCyberMeteo(): Promise<CyberMeteo> {
  // 1. Lookup cache
  const cached = await readCache();
  if (
    cached &&
    Date.now() - new Date(cached.computedAt).getTime() < CACHE_TTL_MS
  ) {
    return cached;
  }

  // 2. Refresh depuis le feed officiel
  try {
    const items = await fetchFeed();
    const meteo = computeMeteo(items, Date.now());
    await writeCache(meteo);
    return meteo;
  } catch (e) {
    // Réseau down / cert-fr indisponible : on retombe sur le cache même périmé
    if (cached) {
      return {
        ...cached,
        summary: cached.summary + " (données mises en cache)",
      };
    }
    // Pas de cache : on retourne un état neutre
    return defaultMeteo();
  }
}

async function fetchFeed(): Promise<FeedItem[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);

  const fetchOne = async (
    url: string,
    kind: FeedItem["kind"],
  ): Promise<FeedItem[]> => {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "HumanixAcademie/1.0 (cyber-meteo)" },
    });
    if (!res.ok) throw new Error(`feed_http_${res.status}`);
    const xml = await res.text();
    return parseRSS(xml, kind);
  };

  try {
    const [alertes, avis] = await Promise.all([
      // Le niveau repose sur les alertes : si leur flux échoue, on laisse
      // l'erreur remonter (repli sur le cache) plutôt que d'afficher un
      // faux « Calme ». Les avis ne sont qu'informatifs.
      fetchOne(FEED_ALERTES, "alerte"),
      fetchOne(FEED_AVIS, "avis").catch(() => [] as FeedItem[]),
    ]);
    return [...alertes, ...avis].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parser RSS minimaliste - on évite une dépendance lourde.
 * Suffisant pour le format CERT-FR qui est un RSS 2.0 standard.
 */
export function parseRSS(xml: string, kind: FeedItem["kind"]): FeedItem[] {
  const items: FeedItem[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = extractTag(block, "title");
    const date = extractTag(block, "pubDate");
    const url = extractTag(block, "link");
    if (title && date) {
      items.push({
        title: stripCdata(title),
        date: new Date(date).toISOString(),
        url: stripCdata(url) || "https://www.cert.ssi.gouv.fr/",
        kind,
      });
    }
  }
  return items;
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = re.exec(block);
  return m?.[1].trim() ?? "";
}

function stripCdata(s: string): string {
  return s
    .replace(/^<!\[CDATA\[/, "")
    .replace(/\]\]>$/, "")
    .trim();
}

/**
 * Niveau fixé par les seules ALERTES publiées récemment. Seuils choisis par
 * Humanix à partir du rythme constaté (une alerte toutes les deux à trois
 * semaines) :
 *  - aucune alerte sur 7 jours            -> vert
 *  - 1 alerte sur 7 jours                 -> jaune
 *  - 2 ou 3 alertes sur 7 jours           -> orange
 *  - 4 alertes sur 7 jours, ou 2 en 24 h  -> rouge
 * Les avis ne comptent pas.
 */
export function levelFor(alerts7d: number, alerts24h: number): AlertLevel {
  if (alerts7d >= 4 || alerts24h >= 2) return "rouge";
  if (alerts7d >= 2) return "orange";
  if (alerts7d >= 1) return "jaune";
  return "vert";
}

export function computeMeteo(items: FeedItem[], now: number): CyberMeteo {
  const ms24h = 24 * 3600 * 1000;
  const ms7d = 7 * 24 * 3600 * 1000;
  const age = (i: FeedItem) => now - new Date(i.date).getTime();
  const recent = (a: FeedItem, b: FeedItem) =>
    new Date(b.date).getTime() - new Date(a.date).getTime();

  const alertes = items.filter((i) => i.kind === "alerte").sort(recent);
  const avis = items.filter((i) => i.kind === "avis").sort(recent);

  const alertes7d = alertes.filter((i) => age(i) < ms7d);
  const last24h = alertes7d.filter((i) => age(i) < ms24h).length;
  const last7d = alertes7d.length;
  const avis7d = avis.filter((i) => age(i) < ms7d).length;
  // Le flux des avis est plafonné : s'il tient tout entier dans les 7 jours,
  // il en existe peut-être d'autres, plus anciens, dans la même fenêtre.
  const avisTronques = avis.length > 0 && avis7d === avis.length;

  const level = levelFor(last7d, last24h);
  const meta = LEVEL_META[level];
  const summary = buildSummary(level, last7d, last24h, alertes7d, {
    count: avis7d,
    truncated: avisTronques,
  });
  const topAlerts = [...alertes7d, ...avis].slice(0, 5).map((i) => ({
    title: i.title.slice(0, 200),
    date: i.date,
    url: i.url,
  }));

  return {
    level,
    label: meta.label,
    emoji: meta.emoji,
    summary,
    topAlerts,
    alertsLast7d: last7d,
    alertsLast24h: last24h,
    advisoriesLast7d: avis7d,
    advisoriesTruncated: avisTronques,
    computedAt: new Date(now).toISOString(),
  };
}

export function buildSummary(
  level: AlertLevel,
  last7d: number,
  last24h: number,
  alertes: { title: string }[],
  avis: { count: number; truncated: boolean },
): string {
  const suiteAvis =
    avis.count > 0
      ? ` ${avis.truncated ? "Au moins " : ""}${avis.count} avis de sécurité sur la même période, sans effet sur le niveau.`
      : "";
  if (level === "vert") {
    return `Aucune alerte CERT-FR publiée sur 7 jours.${suiteAvis}`;
  }
  const dont24h =
    last24h > 0 ? `, dont ${last24h} dans les dernières 24 h` : "";
  const themes = extractThemes(alertes.slice(0, 8));
  const themesTxt = themes.length > 0 ? ` Thèmes : ${themes.join(", ")}.` : "";
  return `${last7d} alerte${last7d > 1 ? "s" : ""} CERT-FR publiée${last7d > 1 ? "s" : ""} sur 7 jours${dont24h}.${themesTxt}${suiteAvis}`;
}

/**
 * Extraction très basique de mots-clés thématiques depuis les titres récents
 * des alertes, pour le résumé. Non-exhaustif, best-effort.
 */
function extractThemes(items: { title: string }[]): string[] {
  const keywords: Record<string, string[]> = {
    phishing: ["phishing", "hameçonnage", "smishing"],
    ransomware: ["ransomware", "rançongiciel", "extorsion"],
    "vulnérabilité critique": ["faille", "cve-", "vulnérabilité critique"],
    "supply chain": ["supply chain", "chaîne d'approvisionnement"],
    Microsoft: ["microsoft", "windows", "office 365", "exchange"],
    Apple: ["apple", "macos", "ios"],
    Linux: ["linux", "kernel"],
  };
  const found = new Set<string>();
  for (const item of items) {
    const title = item.title.toLowerCase();
    for (const [theme, kws] of Object.entries(keywords)) {
      if (kws.some((k) => title.includes(k))) {
        found.add(theme);
      }
    }
  }
  return Array.from(found).slice(0, 3);
}

function defaultMeteo(): CyberMeteo {
  return {
    level: "vert",
    label: LEVEL_META.vert.label,
    emoji: LEVEL_META.vert.emoji,
    summary:
      "Données CERT-FR temporairement indisponibles. Retentez plus tard.",
    topAlerts: [],
    alertsLast7d: 0,
    alertsLast24h: 0,
    computedAt: new Date().toISOString(),
  };
}

// =====================================================================
// CACHE DISQUE
// =====================================================================
async function readCache(): Promise<CyberMeteo | null> {
  try {
    const raw = await fs.readFile(CACHE_FILE, "utf8");
    return JSON.parse(raw) as CyberMeteo;
  } catch {
    return null;
  }
}

async function writeCache(meteo: CyberMeteo): Promise<void> {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(CACHE_FILE, JSON.stringify(meteo, null, 2));
  } catch {
    // best-effort
  }
}
