"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Profil public d'un reseau de microblog, jouable : nom, identifiant, bio
// (ligne par ligne), lieu, site, date d'inscription, compteurs et chaque
// publication se marquent d'un clic.

import type { Media } from "@/lib/investigations/types";
import type { PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";
import { initials } from "./piece-utils";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "x-profile-mockup" }>;
  map: PieceMap;
};

export default function XProfilePiece({ media, map, ...interaction }: Props) {
  const m = media.data;
  const zone = (key: string) => map.zones.find((z) => z.key === key);
  const avatar = initials(m.displayName);

  return (
    <div className="max-w-2xl mx-auto rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
      <div
        aria-hidden="true"
        className="h-24 bg-gradient-to-br from-sky-400 via-cyan-500 to-blue-600"
      />

      <div className="relative px-5 pt-14 pb-4">
        <div
          aria-hidden="true"
          className="absolute -top-12 left-5 w-24 h-24 rounded-full border-4 border-white dark:border-slate-900 bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white font-extrabold text-3xl shadow-md"
        >
          {avatar}
        </div>

        <h3 className="font-extrabold text-xl text-gray-900 dark:text-gray-100 leading-relaxed">
          <PieceText zone={zone("displayName")} {...interaction} />
          {m.verified && (
            <span className="text-sky-500 ml-1" title="Compte vérifié">
              ✔<span className="sr-only"> compte vérifié</span>
            </span>
          )}
        </h3>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          <PieceText zone={zone("handle")} {...interaction} />
        </p>

        <p className="text-sm text-gray-800 dark:text-gray-200 mt-3 whitespace-pre-wrap leading-relaxed">
          <PieceText zone={zone("bio")} {...interaction} />
        </p>

        <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-xs text-gray-500 dark:text-gray-400 mt-3 leading-relaxed">
          {zone("location") && (
            <span>
              <span aria-hidden="true">📍 </span>
              <PieceText zone={zone("location")} {...interaction} />
            </span>
          )}
          {zone("website") && (
            <span className="text-sky-600 dark:text-sky-400 break-all">
              <span aria-hidden="true">🔗 </span>
              <PieceText zone={zone("website")} {...interaction} />
            </span>
          )}
          {zone("joinedDate") && (
            <span>
              <span aria-hidden="true">📅 </span>
              <PieceText zone={zone("joinedDate")} {...interaction} />
            </span>
          )}
        </div>

        <div className="flex items-center gap-4 flex-wrap text-sm mt-3 text-gray-700 dark:text-gray-300 leading-relaxed">
          <span>
            <PieceText zone={zone("following")} {...interaction} />
          </span>
          <span>
            <PieceText zone={zone("followers")} {...interaction} />
          </span>
        </div>
      </div>

      <div className="border-t border-gray-200 dark:border-slate-700 px-5 py-2 text-sm font-bold text-gray-900 dark:text-gray-100">
        Publications
      </div>

      <div>
        {m.recentPosts.map((p, i) => (
          <article
            key={i}
            className="border-t border-gray-200 dark:border-slate-700 px-5 py-3 flex gap-3"
          >
            <div
              aria-hidden="true"
              className="shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white font-bold text-sm"
            >
              {avatar}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                <span className="font-bold text-gray-900 dark:text-gray-100 text-sm">
                  {m.displayName}
                </span>{" "}
                · {p.timeAgo}
              </div>
              <p className="text-sm text-gray-800 dark:text-gray-200 mt-1 whitespace-pre-wrap leading-relaxed">
                <PieceText zone={zone(`post${i}`)} {...interaction} />
              </p>
              {p.photoEmoji && (
                <div
                  aria-hidden="true"
                  className="mt-2 aspect-[16/8] rounded-xl bg-gradient-to-br from-sky-100 to-purple-100 dark:from-sky-950 dark:to-purple-950 flex items-center justify-center text-5xl"
                >
                  {p.photoEmoji}
                </div>
              )}
              {zone(`postLocation${i}`) && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5">
                  <span aria-hidden="true">📍 </span>
                  <PieceText zone={zone(`postLocation${i}`)} {...interaction} />
                </p>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
