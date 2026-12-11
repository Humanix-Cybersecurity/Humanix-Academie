"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Publication d'un reseau social grand public, jouable : auteur, date,
// lieu, texte et photo se marquent d'un clic.

import type { Media } from "@/lib/investigations/types";
import type { PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";
import { initials } from "./piece-utils";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "facebook-mockup" }>;
  map: PieceMap;
};

const PHOTO_EMOJI: Record<string, string> = {
  "vacation-beach": "🏖️",
  "kids-school": "🎒",
  "house-keys": "🔑",
  "new-car": "🚗",
};

export default function FacebookPiece({ media, map, ...interaction }: Props) {
  const m = media.data;
  const zone = (key: string) => map.zones.find((z) => z.key === key);

  return (
    <div className="max-w-2xl mx-auto rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
      <div className="bg-blue-600 text-white px-4 py-2 text-xs font-bold tracking-wider">
        RÉSEAU SOCIAL - POST PUBLIC
      </div>

      <div className="px-5 py-4 flex items-start gap-3">
        <div
          aria-hidden="true"
          className="shrink-0 w-12 h-12 rounded-full bg-gradient-to-br from-pink-500 to-rose-600 flex items-center justify-center text-white font-bold text-lg"
        >
          {initials(m.author)}
        </div>
        <div className="flex-1 min-w-0 leading-relaxed">
          <div className="font-bold text-gray-900 dark:text-gray-100">
            <PieceText zone={zone("author")} {...interaction} />
          </div>
          <div className="flex items-center gap-1 flex-wrap text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            <span>
              <PieceText zone={zone("timeAgo")} {...interaction} />
            </span>
            {zone("location") && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  <span aria-hidden="true">📍 </span>
                  <PieceText zone={zone("location")} {...interaction} />
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="px-5 pb-3">
        <div className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">
          <PieceText zone={zone("body")} {...interaction} />
        </div>
      </div>

      {m.photo && (
        <figure>
          <div
            aria-hidden="true"
            className="aspect-[16/10] bg-gradient-to-br from-sky-200 to-orange-200 dark:from-sky-900 dark:to-orange-900 flex items-center justify-center text-6xl"
          >
            {PHOTO_EMOJI[m.photo] ?? "📷"}
          </div>
          <figcaption className="px-5 py-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-800/50">
            <PieceText zone={zone("photo")} {...interaction} />
          </figcaption>
        </figure>
      )}
    </div>
  );
}
