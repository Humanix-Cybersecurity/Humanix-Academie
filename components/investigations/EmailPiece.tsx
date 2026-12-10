"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Le mail d'une enquete, jouable : tout ce qui s'y lit se marque d'un clic.
// Meme allure que EmailMockup (qui reste le rendu des scenarios non
// ancres), avec deux outils d'enquete :
//   - la cible reelle des liens, au survol ou par le bouton (le survol
//     n'existe pas sur une tablette, cf. le bouton) ;
//   - le panneau "Détails" (adresse de reponse, etc.), ferme par defaut.

import { useState } from "react";
import type { Media } from "@/lib/investigations/types";
import type { Piece, PieceMap } from "@/lib/investigations/pieces";
import PieceText, { type PieceInteraction } from "./PieceText";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "email-mockup" }>;
  map: PieceMap;
};

export default function EmailPiece({ media, map, ...interaction }: Props) {
  const m = media.data;
  const [showTargets, setShowTargets] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [inspected, setInspected] = useState<Piece | null>(null);

  const zone = (key: string) => map.zones.find((z) => z.key === key);
  const linkZones = map.zones.filter((z) => z.zone === "link");
  const detailZones = map.zones.filter((z) => z.zone === "detail");
  const linkPieces = map.zones
    .flatMap((z) => z.pieces)
    .filter((p) => p.realHref !== undefined);

  const targetsOpen = showTargets || interaction.reveal;
  const detailsOpen = showDetails || interaction.reveal;
  const shared = { ...interaction, onInspect: setInspected };
  const linkClass = "text-blue-600 dark:text-blue-400 underline";
  const toolClass =
    "text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200 hover:border-accent-400 aria-pressed:border-accent-500 aria-pressed:bg-accent-50 dark:aria-pressed:bg-accent-950/40";

  return (
    <div className="rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
      <div className="bg-gray-100 dark:bg-slate-800 border-b border-gray-300 dark:border-slate-700 px-4 py-2 flex items-center gap-2 flex-wrap">
        <div className="flex gap-1" aria-hidden="true">
          <span className="w-3 h-3 rounded-full bg-red-400" />
          <span className="w-3 h-3 rounded-full bg-amber-400" />
          <span className="w-3 h-3 rounded-full bg-emerald-400" />
        </div>
        <span className="ml-3 text-xs text-gray-500 dark:text-gray-400 font-mono flex-1">
          Boîte de réception
        </span>
        {!interaction.reveal && linkPieces.length > 0 && (
          <button
            type="button"
            className={toolClass}
            aria-pressed={showTargets}
            onClick={() => setShowTargets((v) => !v)}
          >
            Cible des liens
          </button>
        )}
        {!interaction.reveal && detailZones.length > 0 && (
          <button
            type="button"
            className={toolClass}
            aria-pressed={showDetails}
            onClick={() => setShowDetails((v) => !v)}
          >
            Détails
          </button>
        )}
      </div>

      <div className="px-5 py-4 border-b border-gray-200 dark:border-slate-700 space-y-2">
        <h3 className="font-bold text-lg text-gray-900 dark:text-gray-100 leading-snug">
          <PieceText zone={zone("subject")} {...shared} />
        </h3>
        <div className="flex items-start gap-3 pt-1">
          <div
            aria-hidden="true"
            className="shrink-0 w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white text-sm font-bold"
          >
            {m.from.slice(0, 1).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0 text-sm leading-relaxed">
            <div>
              <span className="font-semibold text-gray-900 dark:text-gray-100">
                <PieceText zone={zone("from")} {...shared} />
              </span>{" "}
              <span className="text-gray-500 dark:text-gray-400 break-all">
                &lt;
                <PieceText zone={zone("fromEmail")} {...shared} />
                &gt;
              </span>
            </div>
            {m.to && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                à :{" "}
                <span className="font-mono">
                  <PieceText zone={zone("to")} {...shared} />
                </span>
              </div>
            )}
            {m.sentAt && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                <PieceText zone={zone("sentAt")} {...shared} />
              </div>
            )}
          </div>
        </div>
        {detailsOpen && detailZones.length > 0 && (
          <dl className="mt-2 rounded-lg bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 px-3 py-2 text-xs space-y-1">
            {detailZones.map((z) => (
              <div key={z.key} className="flex gap-2 flex-wrap">
                <dt className="text-gray-500 dark:text-gray-400">{z.name} :</dt>
                <dd className="font-mono text-gray-800 dark:text-gray-100 break-all">
                  <PieceText zone={z} {...shared} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="px-5 py-4">
        <div className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">
          <PieceText
            zone={zone("body")}
            {...shared}
            linkClassName={linkClass}
          />
        </div>

        {linkZones.length > 0 && (
          <div className="mt-4 space-y-1.5 text-sm">
            {linkZones.map((z) => (
              <div key={z.key}>
                <PieceText zone={z} {...shared} linkClassName={linkClass} />
              </div>
            ))}
          </div>
        )}

        {zone("attachment") && (
          <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 text-sm">
            <span aria-hidden="true">📎</span>
            <span className="font-mono">
              <PieceText zone={zone("attachment")} {...shared} />
            </span>
          </div>
        )}
      </div>

      {linkPieces.length > 0 && (
        <div
          className="border-t border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/70 px-4 py-1.5 text-xs font-mono text-gray-600 dark:text-gray-300 min-h-[28px] break-all"
          aria-live="polite"
        >
          {targetsOpen ? (
            <ul className="space-y-0.5">
              {linkPieces.map((p) => (
                <li key={p.id}>
                  <span className="text-gray-400 dark:text-gray-500">
                    « {p.text.trim().slice(0, 40)}
                    {p.text.trim().length > 40 ? "…" : ""} » mène à{" "}
                  </span>
                  {p.realHref}
                </li>
              ))}
            </ul>
          ) : inspected?.realHref ? (
            inspected.realHref
          ) : (
            <span className="text-gray-400 dark:text-gray-500 font-sans italic">
              Survole un lien pour voir où il mène vraiment.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
