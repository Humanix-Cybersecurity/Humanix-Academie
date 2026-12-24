// SPDX-License-Identifier: AGPL-3.0-or-later
// Generation auto du /sitemap.xml par Next.js App Router.
// Cf. https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap
//
// On liste les pages publiques marketing - celles qu'on veut faire indexer
// par Google / Bing / Qwant / Ecosia. Pas les zones logues (/admin, /apprendre,
// /profil, etc.) qui sont déjà en disallow dans robots.ts.
//
// Le sitemap est COMPLETE dynamiquement avec :
//   - Les articles de la librairie (/librairie/[slug]) -> vitrine SEO
//   - Les anecdotes publiees (/anecdotes/[slug]) -> dernieres news
//   - Les experts publics (/experts/[slug]) -> profils contributeurs
//   - Les incidents urgence-cyber (/urgence-cyber/[slug]) -> hub d'urgence
//
// Priorites :
//   - 1.0 : page d'accueil (la plus importante)
//   - 0.9 : pages strategiques (tarifs, comparatif, dpo)
//   - 0.7 : pages identite (manifeste, sécurité, communaute, presse)
//   - 0.5 : outils gratuits (audit-flash, cyber-meteo, anecdotes, observatoire)
//   - 0.3 : pages legales (mentions, cgv, cgu, cookies, confidentialite)

import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { estInstanceDemo } from "@/lib/demo-mode/lien-demo";
import {
  cheminFiche,
  cheminMission,
  listMissions,
} from "@/lib/missions/catalogue";
import { getAppBaseUrl } from "@/lib/subdomain-tenant";
import { INCIDENTS } from "@/lib/urgence-cyber/incidents";

const PROD_URL = getAppBaseUrl();

type SitemapEntry = {
  path: string;
  priority: number;
  changeFrequency:
    "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
};

const PAGES: SitemapEntry[] = [
  // Accueil
  { path: "/", priority: 1.0, changeFrequency: "weekly" },

  // Pages strategiques. Pas /demo : elle repond 404 hors de l'instance de
  // demonstration, qui l'annonce elle-meme (voir plus bas).
  { path: "/tarifs", priority: 0.9, changeFrequency: "monthly" },
  { path: "/comparatif", priority: 0.9, changeFrequency: "monthly" },
  { path: "/ressources", priority: 0.9, changeFrequency: "weekly" },
  { path: "/dpo", priority: 0.9, changeFrequency: "monthly" },
  { path: "/pour-les-daf", priority: 0.9, changeFrequency: "monthly" },

  // Pages identite & valeurs
  { path: "/manifeste", priority: 0.8, changeFrequency: "monthly" },
  { path: "/communaute", priority: 0.8, changeFrequency: "weekly" },
  { path: "/presse", priority: 0.7, changeFrequency: "monthly" },
  { path: "/securite", priority: 0.7, changeFrequency: "monthly" },
  {
    path: "/securite/rapport-audit",
    priority: 0.6,
    changeFrequency: "monthly",
  },
  {
    path: "/securite/audits-externes",
    priority: 0.6,
    changeFrequency: "monthly",
  },
  { path: "/integrations", priority: 0.7, changeFrequency: "monthly" },
  { path: "/famille", priority: 0.7, changeFrequency: "monthly" },
  { path: "/experts", priority: 0.6, changeFrequency: "weekly" },
  { path: "/contact", priority: 0.6, changeFrequency: "yearly" },

  // Outils gratuits / lead gen
  { path: "/librairie", priority: 0.9, changeFrequency: "weekly" },
  { path: "/audit-flash", priority: 0.7, changeFrequency: "monthly" },
  // Missions publiques : le scenario et sa fiche (lib/missions/catalogue.ts).
  ...listMissions().flatMap((m): SitemapEntry[] => [
    { path: cheminMission(m.slug), priority: 0.9, changeFrequency: "monthly" },
    { path: cheminFiche(m.slug), priority: 0.6, changeFrequency: "monthly" },
  ]),
  { path: "/diagnostic-nis2", priority: 0.8, changeFrequency: "monthly" },
  { path: "/cyber-meteo", priority: 0.6, changeFrequency: "hourly" },
  { path: "/observatoire-fuites", priority: 0.6, changeFrequency: "daily" },
  { path: "/anecdotes", priority: 0.6, changeFrequency: "weekly" },
  { path: "/urgence-cyber", priority: 0.7, changeFrequency: "monthly" },

  // Badges Detective publics (Mode Enqueteur partage social).
  // Tres faible priorite SEO car ces pages sont surtout cibles de
  // partage direct (LinkedIn/X), pas de crawl Google profond.
  {
    path: "/badges/detective/detective-junior",
    priority: 0.4,
    changeFrequency: "yearly",
  },
  {
    path: "/badges/detective/detective-confirme",
    priority: 0.4,
    changeFrequency: "yearly",
  },
  {
    path: "/badges/detective/cyber-sherlock",
    priority: 0.4,
    changeFrequency: "yearly",
  },
  {
    path: "/badges/detective/maitre-detective",
    priority: 0.4,
    changeFrequency: "yearly",
  },

  // Auth (publiques)
  { path: "/connexion", priority: 0.4, changeFrequency: "yearly" },
  { path: "/signup", priority: 0.5, changeFrequency: "yearly" },

  // Legal
  { path: "/mentions-legales", priority: 0.3, changeFrequency: "yearly" },
  { path: "/confidentialite", priority: 0.3, changeFrequency: "yearly" },
  { path: "/cookies", priority: 0.3, changeFrequency: "yearly" },
  { path: "/cgv", priority: 0.3, changeFrequency: "yearly" },
  { path: "/cgu", priority: 0.3, changeFrequency: "yearly" },
  { path: "/accessibilite", priority: 0.3, changeFrequency: "yearly" },
];

// Sans cette ligne, Next fige le plan pendant `next build`, ou la base n'est
// pas joignable. Releve en production le 17 decembre 2026 : aucun article ni
// aucune anecdote n'etait annonce.
export const dynamic = "force-dynamic";

// lastModified n'est annonce que s'il est vrai. Les pages ecrites dans le code
// n'en ont pas, leur date n'est connue nulle part. Les articles non plus :
// leur updatedAt change a chaque lecture, avec le compteur de vues.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // La demo sert les memes pages que la production. Elle n'annonce que la
  // seule qui lui est propre, pour ne pas lui faire concurrence.
  if (await estInstanceDemo()) {
    return [{ url: `${PROD_URL}/demo`, changeFrequency: "monthly" }];
  }

  return [
    ...PAGES.map((p) => ({
      url: `${PROD_URL}${p.path}`,
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
    // Incidents urgence-cyber (statiques en code, pas en DB)
    ...INCIDENTS.map((i) => ({
      url: `${PROD_URL}/urgence-cyber/${i.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
    ...(await depuisLaBase("articles", articles)),
    ...(await depuisLaBase("anecdotes", anecdotes)),
    ...(await depuisLaBase("experts", experts)),
  ];
}

/** Base injoignable : le plan garde ses autres pages au lieu d'echouer. */
async function depuisLaBase(
  quoi: string,
  lire: () => Promise<MetadataRoute.Sitemap>,
): Promise<MetadataRoute.Sitemap> {
  try {
    return await lire();
  } catch (err) {
    console.warn(`sitemap: lecture impossible (${quoi})`, err);
    return [];
  }
}

// Articles de la librairie (vitrine SEO publique).
// Priorite 0.7 par article pour aider le crawler a hierarchiser les
// URLs les plus susceptibles d'apporter du trafic organique.
async function articles(): Promise<MetadataRoute.Sitemap> {
  const lignes = await db.libraryArticle.findMany({
    where: { isPublished: true },
    select: { slug: true },
    orderBy: { viewCount: "desc" },
    take: 500,
  });
  return lignes.map((a) => ({
    url: `${PROD_URL}/librairie/${a.slug}`,
    changeFrequency: "monthly",
    priority: 0.7,
  }));
}

async function anecdotes(): Promise<MetadataRoute.Sitemap> {
  const lignes = await db.weeklyAnecdote.findMany({
    where: { isActive: true, publishedAt: { not: null } },
    select: { slug: true, updatedAt: true },
    orderBy: { publishedAt: "desc" },
    take: 200,
  });
  return lignes.map((a) => ({
    url: `${PROD_URL}/anecdotes/${a.slug}`,
    lastModified: a.updatedAt,
    changeFrequency: "yearly",
    priority: 0.5,
  }));
}

// Experts publics (profils marketplace)
async function experts(): Promise<MetadataRoute.Sitemap> {
  const lignes = await db.expertProfile.findMany({
    where: { isPublished: true },
    select: { slug: true, updatedAt: true },
    take: 200,
  });
  return lignes.map((e) => ({
    url: `${PROD_URL}/experts/${e.slug}`,
    lastModified: e.updatedAt,
    changeFrequency: "monthly",
    priority: 0.4,
  }));
}
