// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Prisma client en lecture seule pour les usages analytiques (forecasts,
// risk-score, heatmaps, exports CSV admin) et les cron de telemetrie.
//
// Principe Least Privilege :
//   - Si DATABASE_URL_READONLY est defini -> on instancie un client
//     dedie qui se connecte avec un user Postgres en read-only
//     (SELECT uniquement, exclu des tables sensibles cf.
//     prisma/sql/setup-readonly-role.sql).
//   - Si DATABASE_URL_READONLY n'est pas defini -> on fallback sur le
//     client principal (`db`). Aucune regression fonctionnelle,
//     juste pas de defense en profondeur.
//
// Securite :
//   - Le client read-only NE PEUT PAS muter la DB meme si un bug code
//     appelait .create() ou .update() : la base refuserait au niveau
//     SQL avec "permission denied". C'est la garantie.
//   - Les credentials read-only peuvent etre rotates independamment.
//   - Si le credentials read-only fuit (log leak, memory dump),
//     l'attaquant ne peut que lire les analytics non-PII (vue
//     v_user_analytics). PasswordHash, mfaSecret, refresh_token sont
//     inaccessibles meme avec ces creds.
//
// USAGE :
//
//   import { dbReadOnly } from "@/lib/db-readonly";
//
//   const stats = await dbReadOnly.tenant.findMany({
//     select: { id: true, plan: true },
//   });
//
//   // Mutations refusees au niveau SQL :
//   // await dbReadOnly.tenant.update(...);  // -> erreur Prisma
//
// NB : on ne change PAS le shape Prisma (typage identique). C'est juste
// un client different qui se connecte avec une URL different.

import { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "./db";
import { etatDuProcessus } from "./etat-processus";

/**
 * Indique si une connection read-only dediee est configuree.
 * Si false, `dbReadOnly` retombe sur le client principal.
 */
export function hasDedicatedReadonlyDb(): boolean {
  return Boolean(process.env.DATABASE_URL_READONLY);
}

function buildClient(): PrismaClient {
  const url = process.env.DATABASE_URL_READONLY;
  if (!url) {
    // Fallback : on retourne le client principal `defaultDb` (singleton
    // de ./db.ts) pour ne rien casser. L'ancien code utilisait un
    // `require("@/lib/db")` lazy en pretendant eviter une dep circulaire,
    // mais ce concern etait theorique (./db n'importe pas ./db-readonly)
    // et faisait planter lib/db-readonly.test.ts au load (vitest ne resout
    // pas le `@/` alias dans un CommonJS require runtime).
    return defaultDb;
  }

  // Prisma 5.2+ : on prefere `datasourceUrl` (singulier) au lieu de
  // l'ancien `datasources: { db: { url } }`. La nouvelle API est plus
  // simple et stable a travers les majors v5 -> v6 -> v7.
  // Cf. https://www.prisma.io/docs/orm/reference/prisma-client-reference#datasourceurl
  return new PrismaClient({
    datasourceUrl: url,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// UN client pour tout le processus, dans tous les modes, comme le client
// principal (cf. ./db.ts et ./etat-processus.ts).
export const dbReadOnly: PrismaClient = etatDuProcessus(
  "prisma-lecture-seule",
  buildClient,
);
