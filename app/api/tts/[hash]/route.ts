// SPDX-License-Identifier: AGPL-3.0-or-later
// GET  /api/tts/[hash]
// HEAD /api/tts/[hash]
//
// Sert un MP3 pre-genere depuis le cache disque (data/tts-cache/<2>/<hash>.mp3).
//
// SECURITE :
//   - Le hash est valide en hex strict (64 chars sha256) : aucun risque de
//     path-traversal car on reconstruit le chemin depuis le hash (pas
//     d'input user qui descend dans le FS).
//   - Pas d'auth : les MP3 sont du contenu pedagogique public, identiques
//     pour tous les apprenants. Le hash etant base sur le contenu, ils ne
//     fuitent rien que le frontend ne puisse déjà deduire du manifest.
//
// PERFORMANCE :
//   - Le fichier est immuable (hash content-addressed) : Cache-Control 1 an
//     immutable. Le navigateur le mettra en cache dur, le CDN ou HAProxy
//     pourra cacher aussi.
//   - On stream le fichier via createReadStream pour pas charger en RAM.
//
// HEAD :
//   - Repondu ici, sans ouvrir le fichier : memes statuts et memes en-tetes
//     que GET, pas de corps.
//   - Sans cet export, Next repondrait a HEAD en appelant GET : un flux
//     serait ouvert sur le fichier pour une requete qui ne lit aucun corps.
//     Garde : scripts/routes-a-flux.test.ts.

import { createReadStream, existsSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { defaultCacheRoot, pathForHash } from "@/lib/tts/cache";

// On ne veut PAS de pre-rendu : ces fichiers sont servis en runtime depuis le FS.
export const dynamic = "force-dynamic";

const HASH_RE = /^[a-f0-9]{64}$/;

type Recherche =
  | { trouve: false; statut: 400 | 404; erreur: Record<string, string> }
  | { trouve: true; chemin: string; entetes: Record<string, string> };

/** Ce que GET et HEAD ont en commun : valider le hash, situer le fichier. */
function chercher(hash: string): Recherche {
  if (!HASH_RE.test(hash)) {
    return { trouve: false, statut: 400, erreur: { error: "invalid_hash" } };
  }

  const chemin = pathForHash(defaultCacheRoot(), hash);

  if (!existsSync(chemin)) {
    return {
      trouve: false,
      statut: 404,
      erreur: {
        error: "not_cached",
        hint: "Lance `npm run tts:build` pour pre-générer le cache.",
      },
    };
  }

  return {
    trouve: true,
    chemin,
    entetes: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(statSync(chemin).size),
      // Hash content-addressed -> immuable -> cache long
      "Cache-Control": "public, max-age=31536000, immutable",
      "Accept-Ranges": "bytes",
      "X-TTS-Source": "humanix-cache",
    },
  };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ hash: string }> },
) {
  const fichier = chercher((await params).hash);
  if (!fichier.trouve) {
    return NextResponse.json(fichier.erreur, { status: fichier.statut });
  }

  const stream = createReadStream(fichier.chemin);
  const webStream = Readable.toWeb(stream) as unknown as ReadableStream;

  return new NextResponse(webStream, { status: 200, headers: fichier.entetes });
}

export async function HEAD(
  _req: Request,
  { params }: { params: Promise<{ hash: string }> },
) {
  const fichier = chercher((await params).hash);
  if (!fichier.trouve) {
    return new NextResponse(null, { status: fichier.statut });
  }

  // Aucun flux n'est ouvert : il n'y a rien a lire, donc rien a fermer.
  return new NextResponse(null, { status: 200, headers: fichier.entetes });
}
