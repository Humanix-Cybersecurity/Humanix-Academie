// SPDX-License-Identifier: AGPL-3.0-or-later
// Stream Server-Sent Events temps reel pour la Live Attack Map.
//
// Approche : long-polling des Event Prisma toutes les N secondes, push
// SSE vers le client. Pas besoin de WebSocket / Redis pour le volume
// PME (max ~100 events/heure).
//
// Sécurité :
//  - Auth ADMIN/MANAGER/SUPERADMIN uniquement
//  - Scoping tenant strict
//  - Heartbeat toutes les 25s pour éviter la fermeture proxy
//
// HEAD :
//  - Repondu ici : memes regles d'acces et memes en-tetes que GET, sans flux.
//  - Sans cet export, Next repondrait a HEAD en appelant GET : la boucle de
//    polling demarrerait pour une requete qui ne lit aucun corps.
//    Garde : scripts/routes-a-flux.test.ts.
//  - Le flux s'arrete aussi quand son lecteur l'annule (`cancel`), pas
//    seulement sur le signal de la requete.

import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { getCurrentTenantId } from "@/lib/current-tenant";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Edge ne supporte pas Prisma directement

const POLL_INTERVAL_MS = 3000;
const HEARTBEAT_INTERVAL_MS = 25000;

const ENTETES_FLUX = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  "x-accel-buffering": "no", // disable buffering pour Nginx/HAProxy si proxy
};

/** Refus eventuel, commun a GET et a HEAD : memes regles, memes statuts. */
async function refus(): Promise<Response | null> {
  const session = await auth();
  if (!session?.user) {
    return new Response("unauthorized", { status: 401 });
  }
  const role = session.user.role;
  if (role !== "ADMIN" && role !== "MANAGER" && role !== "SUPERADMIN") {
    return new Response("forbidden", { status: 403 });
  }
  return null;
}

export async function HEAD() {
  const non = await refus();
  if (non) return new Response(null, { status: non.status });

  // Aucun flux n'est cree : ni minuteur, ni requete en base.
  return new Response(null, { headers: ENTETES_FLUX });
}

export async function GET(req: NextRequest) {
  const non = await refus();
  if (non) return non;
  const tenantId = await getCurrentTenantId();

  const encoder = new TextEncoder();

  // Curseur : on pousse uniquement les events plus recents que ce timestamp
  let lastSeenAt = new Date(Date.now() - 60_000); // depart : 1 min en arriere

  // Pose par `start`, appele par le signal de la requete et par `cancel`.
  let arreter = () => {};

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
            ),
          );
        } catch {
          closed = true;
        }
      };

      // Initial : on annonce que le stream est ouvert
      send("ready", { startedAt: new Date().toISOString() });

      // Boucle de polling
      const poll = async () => {
        if (closed) return;
        try {
          const events = await db.event.findMany({
            where: {
              tenantId,
              createdAt: { gt: lastSeenAt },
              type: {
                in: [
                  "episode_completed",
                  "phishing_clicked",
                  "phishing_reported",
                  "shop_purchase",
                  "level_up",
                  "user_invited",
                  "saison_completed",
                ],
              },
            },
            orderBy: { createdAt: "asc" },
            include: {
              user: {
                select: { id: true, name: true, email: true, service: true },
              },
            },
            take: 50,
          });

          for (const e of events) {
            send("event", {
              id: e.id,
              type: e.type,
              createdAt: e.createdAt.toISOString(),
              user: e.user
                ? {
                    name: e.user.name ?? e.user.email.split("@")[0],
                    service: e.user.service,
                  }
                : null,
              payload: e.payload,
            });
            lastSeenAt = e.createdAt;
          }
        } catch (err) {
          // On log mais on ne casse pas le stream pour autant
          console.warn("[live-events] poll error:", err);
        }
      };

      const pollTimer = setInterval(poll, POLL_INTERVAL_MS);
      // Premier poll immediat
      poll();

      // Heartbeat pour que les proxys ne ferment pas la connexion
      const heartbeatTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: heartbeat\n\n`));
        } catch {
          closed = true;
        }
      }, HEARTBEAT_INTERVAL_MS);

      arreter = () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(heartbeatTimer);
      };

      // Cleanup quand le client coupe la connexion
      req.signal.addEventListener("abort", () => {
        arreter();
        try {
          controller.close();
        } catch {}
      });
    },
    // Cleanup quand le lecteur abandonne le flux sans que la requete soit
    // interrompue : les deux minuteurs s'arretent avec lui.
    cancel() {
      arreter();
    },
  });

  return new Response(stream, { headers: ENTETES_FLUX });
}
