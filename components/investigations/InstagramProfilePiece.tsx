"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Profil public d'un reseau de partage de photos, jouable : identifiant,
// nom, bio (ligne par ligne), lien, compteurs, et pour chaque photo sa
// legende et son lieu. L'ancienne maquette masquait la legende des que la
// photo portait un lieu : ici les deux se lisent, donc les deux se marquent.

import type { Media } from "@/lib/investigations/types";
import { formatCount, type PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";
import { initials } from "./piece-utils";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "instagram-profile-mockup" }>;
  map: PieceMap;
};

export default function InstagramProfilePiece({
  media,
  map,
  ...interaction
}: Props) {
  const m = media.data;
  const zone = (key: string) => map.zones.find((z) => z.key === key);

  return (
    <div className="max-w-2xl mx-auto rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
      <div className="bg-gradient-to-r from-purple-600 via-pink-600 to-orange-500 text-white px-4 py-2 text-xs font-bold tracking-wider text-center">
        PROFIL PHOTO - PUBLIC
      </div>

      <div className="px-5 py-5 flex items-start gap-5 flex-wrap">
        <div
          aria-hidden="true"
          className="shrink-0 w-20 h-20 rounded-full border-4 border-pink-400 bg-gradient-to-br from-orange-400 to-pink-500 flex items-center justify-center text-white font-extrabold text-2xl"
        >
          {initials(m.displayName)}
        </div>

        <div className="flex-1 min-w-[200px] leading-relaxed">
          <p className="text-lg text-gray-900 dark:text-gray-100">
            <PieceText zone={zone("handle")} {...interaction} />
          </p>

          <div className="flex items-center gap-x-4 gap-y-1 flex-wrap mt-2 text-sm text-gray-700 dark:text-gray-300">
            {m.posts !== undefined && (
              <span>{formatCount(m.posts)} publications</span>
            )}
            <span>
              <PieceText zone={zone("followers")} {...interaction} />
            </span>
            <span>
              <PieceText zone={zone("following")} {...interaction} />
            </span>
          </div>

          <div className="mt-3 text-sm">
            <p className="font-bold text-gray-900 dark:text-gray-100">
              <PieceText zone={zone("displayName")} {...interaction} />
            </p>
            <p className="text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed mt-1">
              <PieceText zone={zone("bio")} {...interaction} />
            </p>
            {zone("website") && (
              <p className="text-sky-600 dark:text-sky-400 mt-1 break-all">
                <span aria-hidden="true">🔗 </span>
                <PieceText zone={zone("website")} {...interaction} />
              </p>
            )}
          </div>
        </div>
      </div>

      <ul className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-gray-200 dark:bg-slate-700 border-t border-gray-200 dark:border-slate-700">
        {m.grid.map((post, i) => (
          <li key={post.id} className="bg-white dark:bg-slate-900">
            <div
              aria-hidden="true"
              className="aspect-[4/3] bg-gradient-to-br from-amber-50 via-pink-50 to-purple-100 dark:from-amber-950 dark:via-pink-950 dark:to-purple-950 flex items-center justify-center text-5xl"
            >
              {post.photoEmoji}
            </div>
            <div className="px-2 py-1.5 text-xs leading-relaxed text-gray-800 dark:text-gray-200 min-h-[3.25rem]">
              <p>
                <PieceText zone={zone(`post${i}`)} {...interaction} />
              </p>
              {zone(`postLocation${i}`) && (
                <p className="text-gray-500 dark:text-gray-400">
                  <span aria-hidden="true">📍 </span>
                  <PieceText zone={zone(`postLocation${i}`)} {...interaction} />
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
