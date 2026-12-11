"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Publication ou message prive d'un reseau professionnel, jouable : auteur,
// titre, date et texte se marquent d'un clic. Outil d'enquete : la fiche de
// profil de l'auteur (anciennete, relations en commun), fermee par defaut.
// C'est ce qu'on ouvre avant de repondre a un inconnu.

import { useState } from "react";
import type { Media } from "@/lib/investigations/types";
import type { PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";
import { initials } from "./piece-utils";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "linkedin-mockup" }>;
  map: PieceMap;
};

export default function LinkedInPiece({ media, map, ...interaction }: Props) {
  const m = media.data;
  const [showProfile, setShowProfile] = useState(false);
  const zone = (key: string) => map.zones.find((z) => z.key === key);
  const detailZones = map.zones.filter((z) => z.zone === "detail");
  const profileOpen = showProfile || interaction.reveal;
  const isPrivate = detailZones.length > 0;

  return (
    <div className="rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden max-w-2xl mx-auto">
      <div className="bg-blue-800 text-white px-4 py-2 flex items-center gap-2">
        <span className="text-xs font-bold tracking-wider">RÉSEAU PRO</span>
        <span className="text-xs opacity-80 ml-auto">
          {isPrivate ? "message privé" : "post public"}
        </span>
      </div>

      <div className="px-5 py-4 flex items-start gap-3">
        <div
          aria-hidden="true"
          className="shrink-0 w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-blue-800 flex items-center justify-center text-white font-bold text-lg"
        >
          {initials(m.author)}
        </div>
        <div className="flex-1 min-w-0 leading-relaxed">
          <div className="font-bold text-gray-900 dark:text-gray-100">
            <PieceText zone={zone("author")} {...interaction} />
          </div>
          <div className="text-sm text-gray-600 dark:text-gray-400">
            <PieceText zone={zone("headline")} {...interaction} />
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            <PieceText zone={zone("timeAgo")} {...interaction} />
          </div>
          {!interaction.reveal && detailZones.length > 0 && (
            <button
              type="button"
              aria-pressed={showProfile}
              onClick={() => setShowProfile((v) => !v)}
              className="mt-2 text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200 hover:border-accent-400 aria-pressed:border-accent-500"
            >
              Voir le profil
            </button>
          )}
          {profileOpen && detailZones.length > 0 && (
            <dl className="mt-2 rounded-lg bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 px-3 py-2 text-xs space-y-1">
              {detailZones.map((z) => (
                <div key={z.key} className="flex gap-2 flex-wrap">
                  <dt className="text-gray-500 dark:text-gray-400">
                    {z.name} :
                  </dt>
                  <dd className="text-gray-800 dark:text-gray-100">
                    <PieceText zone={z} {...interaction} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>

      <div className="px-5 pb-4">
        <div className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">
          <PieceText zone={zone("body")} {...interaction} />
        </div>
      </div>

      {(m.reactions || m.comments) && (
        <div className="border-t border-gray-200 dark:border-slate-700 px-5 py-3 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
          <span>{m.reactions ? `${m.reactions} réactions` : ""}</span>
          <span>{m.comments ? `${m.comments} commentaires` : ""}</span>
        </div>
      )}
    </div>
  );
}
