// SPDX-License-Identifier: AGPL-3.0-or-later
// Client Prisma : UN par processus, dans tous les modes.
//
// Next charge ce module plusieurs fois dans le meme processus : a chaque
// rechargement a chaud en developpement, et une fois par ensemble compile
// (les routes, les pages et leurs actions) en production comme en
// developpement. Chaque copie ouvrirait son client, donc sa reserve de
// connexions : le client est range pour tout le processus (cf.
// lib/etat-processus.ts).
import { PrismaClient } from "@prisma/client";
import { etatDuProcessus } from "./etat-processus";

export const db = etatDuProcessus(
  "prisma",
  () =>
    new PrismaClient({
      log:
        process.env.NODE_ENV === "development"
          ? ["query", "error", "warn"]
          : ["error"],
    }),
);
