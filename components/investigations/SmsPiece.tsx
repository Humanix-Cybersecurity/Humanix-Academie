"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Le SMS d'une enquete, jouable : expediteur, heure et message se marquent
// d'un clic. Outil d'enquete : la fiche de l'expediteur (numero reel,
// historique), fermee par defaut.

import { useState } from "react";
import type { PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";

type Props = PieceInteraction & {
  map: PieceMap;
};

export default function SmsPiece({ map, ...interaction }: Props) {
  const [showDetails, setShowDetails] = useState(false);
  const zone = (key: string) => map.zones.find((z) => z.key === key);
  const detailZones = map.zones.filter((z) => z.zone === "detail");
  const detailsOpen = showDetails || interaction.reveal;

  return (
    <div className="max-w-md mx-auto">
      <div className="rounded-3xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="bg-gray-200 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 px-4 py-3 text-center">
          <p className="text-sm text-gray-700 dark:text-gray-200 font-mono">
            <PieceText zone={zone("from")} {...interaction} />
          </p>
          {zone("receivedAt") && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              <PieceText zone={zone("receivedAt")} {...interaction} />
            </p>
          )}
          {!interaction.reveal && detailZones.length > 0 && (
            <button
              type="button"
              aria-pressed={showDetails}
              onClick={() => setShowDetails((v) => !v)}
              className="mt-2 text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200 hover:border-accent-400 aria-pressed:border-accent-500"
            >
              Infos sur l&apos;expéditeur
            </button>
          )}
          {detailsOpen && detailZones.length > 0 && (
            <dl className="mt-2 text-left rounded-lg bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 px-3 py-2 text-xs space-y-1">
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

        <div className="p-5 bg-gray-50 dark:bg-slate-900 min-h-[180px]">
          <div className="inline-block max-w-[90%] bg-gray-200 dark:bg-slate-700 text-gray-900 dark:text-gray-100 rounded-2xl rounded-tl-sm px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words">
            <PieceText zone={zone("body")} {...interaction} />
          </div>
        </div>

        <div
          aria-hidden="true"
          className="bg-gray-200 dark:bg-slate-800 border-t border-gray-300 dark:border-slate-700 px-4 py-3 flex items-center gap-2"
        >
          <div className="flex-1 bg-white dark:bg-slate-900 rounded-full h-7 border border-gray-300 dark:border-slate-700 px-3 flex items-center text-xs text-gray-400">
            Message…
          </div>
        </div>
      </div>
    </div>
  );
}
