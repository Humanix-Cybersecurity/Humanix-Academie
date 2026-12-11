"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Scene dessinee, jouable : chaque objet se marque d'un clic.
//
// L'ancien rendu posait des emojis sur un fond, avec un libelle qui disait
// souvent la reponse (« Poubelle non securisee »), puis une liste de cases.
// Ici la scene est un dessin : l'objet montre son etat, son nom reste
// neutre, et ce qu'un dessin ne peut pas montrer (l'heure, ce qui manque)
// se lit dans le panneau « Regarder de plus pres ».

import { useState } from "react";
import type { Media } from "@/lib/investigations/types";
import type { Piece, PieceMap } from "@/lib/investigations/pieces";
import PieceText, { pieceState, type PieceInteraction } from "./PieceText";
import { SCENE_PROPS, type SceneItem } from "./scene-props";

type Props = PieceInteraction & {
  media: Extract<Media, { type: "photo-office-mockup" }>;
  map: PieceMap;
};

type SceneType = NonNullable<Props["media"]["data"]["sceneType"]>;

const W = 160;
const H = 100;

const TITLES: Record<SceneType, string> = {
  office: "Un bureau",
  meeting_room: "Une salle de réunion",
  piggyback: "L'entrée du bâtiment",
  parking: "L'entrée du parking",
  trash_bin: "Le contenu d'une poubelle",
  public_wifi: "Le hall de la conférence",
};

function Backdrop({ type }: { type: SceneType }) {
  switch (type) {
    case "office":
      return (
        <>
          <rect width={W} height={40} fill="#e7e5e4" />
          <rect y={40} width={W} height={60} fill="#d6d3d1" />
          <line
            x1={0}
            x2={W}
            y1={40}
            y2={40}
            stroke="#a8a29e"
            strokeWidth={0.6}
          />
          <path
            d="M16 38 L128 38 L140 76 L4 76 Z"
            fill="#d9a560"
            stroke="#92400e"
            strokeWidth={0.6}
          />
          <rect
            x={4}
            y={76}
            width={136}
            height={7}
            fill="#b07d3c"
            stroke="#92400e"
            strokeWidth={0.6}
          />
          <rect x={8} y={83} width={4} height={17} fill="#92400e" />
          <rect x={132} y={83} width={4} height={17} fill="#92400e" />
        </>
      );
    case "meeting_room":
      return (
        <>
          <rect width={W} height={42} fill="#e2e8f0" />
          <rect y={42} width={W} height={58} fill="#93a5bd" />
          <line
            x1={0}
            x2={W}
            y1={42}
            y2={42}
            stroke="#64748b"
            strokeWidth={0.6}
          />
          <path
            d="M24 50 L126 50 Q140 50 142 62 L146 84 Q147 92 136 92 L16 92 Q5 92 6 84 L10 62 Q12 50 24 50 Z"
            fill="#c8915a"
            stroke="#7c4a1e"
            strokeWidth={0.7}
          />
        </>
      );
    case "piggyback":
      return (
        <>
          <rect width={W} height={80} fill="#e2e8f0" />
          <rect y={80} width={W} height={20} fill="#cbd5e1" />
          <line
            x1={0}
            x2={W}
            y1={80}
            y2={80}
            stroke="#64748b"
            strokeWidth={0.6}
          />
          {[20, 60, 100, 140].map((x) => (
            <line
              key={x}
              x1={x}
              x2={x - 8}
              y1={80}
              y2={100}
              stroke="#94a3b8"
              strokeWidth={0.4}
            />
          ))}
          <rect
            x={58}
            y={22}
            width={44}
            height={58}
            fill="#f1f5f9"
            stroke="#94a3b8"
            strokeWidth={0.8}
          />
        </>
      );
    case "parking":
      return (
        <>
          <rect width={W} height={34} fill="#cbd5e1" />
          <rect x={0} y={10} width={60} height={24} fill="#94a3b8" />
          {[6, 18, 30, 42].map((x) => (
            <rect key={x} x={x} y={15} width={7} height={5} fill="#e2e8f0" />
          ))}
          <rect y={34} width={W} height={66} fill="#4b5563" />
          <line
            x1={0}
            x2={W}
            y1={34}
            y2={34}
            stroke="#1f2937"
            strokeWidth={0.8}
          />
          {[8, 34, 60, 86, 112, 138].map((x) => (
            <rect key={x} x={x} y={69} width={14} height={1.4} fill="#e5e7eb" />
          ))}
          {Array.from({ length: 22 }, (_, i) => (
            <line
              key={i}
              x1={(i * 37) % W}
              x2={((i * 37) % W) - 2}
              y1={(i * 23) % 34}
              y2={((i * 23) % 34) + 5}
              stroke="#f8fafc"
              strokeWidth={0.35}
              opacity={0.8}
            />
          ))}
        </>
      );
    case "trash_bin":
      return (
        <>
          <rect width={W} height={H} fill="#d6d3d1" />
          <rect
            x={10}
            y={6}
            width={140}
            height={88}
            rx={10}
            fill="#475569"
            stroke="#1e293b"
            strokeWidth={1}
          />
          <rect x={16} y={12} width={128} height={76} rx={6} fill="#1e293b" />
          <path
            d="M16 30 Q60 18 144 34 L144 82 Q144 88 138 88 L22 88 Q16 88 16 82 Z"
            fill="#334155"
          />
        </>
      );
    case "public_wifi":
      return (
        <>
          <rect width={W} height={74} fill="#f1f5f9" />
          <rect y={74} width={W} height={26} fill="#cbd5e1" />
          <line
            x1={0}
            x2={W}
            y1={74}
            y2={74}
            stroke="#94a3b8"
            strokeWidth={0.6}
          />
          {/* le telephone, tenu au premier plan */}
          <rect
            x={4}
            y={4}
            width={68}
            height={92}
            rx={5}
            fill="#0f172a"
            stroke="#020617"
            strokeWidth={0.8}
          />
          <rect x={7} y={8} width={62} height={84} rx={2.4} fill="#e2e8f0" />
          <text
            x={38}
            y={15}
            fontSize={3.4}
            fontWeight={700}
            textAnchor="middle"
            fill="#0f172a"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            Wi-Fi
          </text>
          <text
            x={11}
            y={22.5}
            fontSize={2.2}
            fill="#64748b"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            RÉSEAUX À PROXIMITÉ
          </text>
        </>
      );
  }
}

const RING: Record<
  ReturnType<typeof pieceState>,
  { stroke: string; fill: string; dash?: string; mark?: string }
> = {
  idle: { stroke: "none", fill: "none" },
  marked: { stroke: "#0d9488", fill: "rgba(20,184,166,0.18)", mark: "●" },
  found: { stroke: "#059669", fill: "rgba(16,185,129,0.2)", mark: "✓" },
  "false-positive": {
    stroke: "#dc2626",
    fill: "rgba(239,68,68,0.18)",
    mark: "✕",
  },
  neutral: { stroke: "#6b7280", fill: "rgba(107,114,128,0.18)", mark: "–" },
  missed: {
    stroke: "#d97706",
    fill: "rgba(245,158,11,0.16)",
    dash: "2 1.4",
    mark: "!",
  },
};

const STATE_LABEL: Record<ReturnType<typeof pieceState>, string> = {
  idle: "",
  marked: "",
  found: "indice trouvé",
  "false-positive": "faux positif",
  neutral: "marqué sans raison",
  missed: "indice manqué",
};

export default function ScenePiece({ media, map, ...interaction }: Props) {
  const { marked, reveal, foundIds, disabled, onToggle } = interaction;
  const [looking, setLooking] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const type: SceneType = media.data.sceneType ?? "office";
  const pieceOf = (item: SceneItem): Piece | undefined =>
    map.zones.find((z) => z.key === `scene:${item.id}`)?.pieces[0];
  const detailZones = map.zones.filter((z) => z.zone === "detail");
  const detailsOpen = showDetails || reveal;

  // Les objets du fond d'abord : ceux du premier plan restent cliquables.
  const items = [...media.data.scene].sort((a, b) => a.y - b.y);
  const lookedAt = items.find((it) => it.id === looking);
  const lookedPiece = lookedAt ? pieceOf(lookedAt) : undefined;

  return (
    <div className="max-w-3xl mx-auto rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
      <div className="bg-slate-800 text-slate-50 px-4 py-2 flex items-center justify-between gap-2 text-xs font-bold tracking-wider">
        <span>SCÈNE - {TITLES[type].toUpperCase()}</span>
        <span className="opacity-70 font-normal normal-case tracking-normal sm:hidden">
          Fais glisser pour tout voir
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block w-full min-w-[560px] select-none"
          role="group"
          aria-label={`${TITLES[type]}, à examiner objet par objet`}
        >
          <Backdrop type={type} />
          {items.map((item) => {
            const piece = pieceOf(item);
            const prop = SCENE_PROPS[item.kind];
            if (!piece) return null;
            const state = pieceState(piece, marked, reveal, foundIds);
            const ring = RING[state];
            const scale = item.scale ?? 1;
            const focused = looking === item.id && !reveal;
            const toggle = () => {
              if (disabled || reveal) return;
              setLooking(item.id);
              onToggle(piece);
            };
            const label = STATE_LABEL[state]
              ? `${piece.text} (${STATE_LABEL[state]})`
              : piece.text;
            return (
              <g
                key={item.id}
                transform={`translate(${(item.x / 100) * W} ${(item.y / 100) * H}) scale(${scale})`}
                data-piece={piece.id}
                data-state={state}
                aria-label={label}
                {...(reveal
                  ? { role: "img" }
                  : {
                      role: "button",
                      tabIndex: 0,
                      "aria-pressed": state === "marked",
                      "aria-disabled": disabled || undefined,
                      onClick: toggle,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggle();
                        }
                      },
                      onMouseEnter: () => setLooking(item.id),
                      onFocus: () => setLooking(item.id),
                      style: {
                        cursor: disabled ? "default" : "pointer",
                        outline: "none",
                      },
                    })}
              >
                <title>{label}</title>
                {/* zone de clic, plus large que le dessin */}
                <rect
                  x={-prop.w - 1.5}
                  y={-prop.h - 1.5}
                  width={prop.w * 2 + 3}
                  height={prop.h * 2 + 3}
                  rx={2}
                  fill={ring.fill === "none" ? "transparent" : ring.fill}
                  stroke={focused && state === "idle" ? "#0d9488" : ring.stroke}
                  strokeWidth={0.7}
                  strokeDasharray={
                    focused && state === "idle" ? "1.2 1.2" : ring.dash
                  }
                />
                {prop.draw(item)}
                {ring.mark && (
                  <g transform={`translate(${prop.w + 1} ${-prop.h - 1})`}>
                    <circle
                      r={2.6}
                      fill={ring.stroke}
                      stroke="#fff"
                      strokeWidth={0.5}
                    />
                    <text
                      fontSize={3}
                      fontWeight={700}
                      fill="#fff"
                      textAnchor="middle"
                      dominantBaseline="central"
                      aria-hidden="true"
                    >
                      {ring.mark}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {!reveal && (
        <p
          aria-live="polite"
          className="px-4 py-2 text-sm min-h-[2.5rem] border-t border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 text-gray-800 dark:text-gray-100"
        >
          {lookedPiece ? (
            <>
              <span className="text-gray-500 dark:text-gray-400">
                Tu regardes :{" "}
              </span>
              {lookedPiece.text}
            </>
          ) : (
            <span className="text-gray-500 dark:text-gray-400">
              Survole ou touche un objet pour voir ce que c&apos;est.
            </span>
          )}
        </p>
      )}

      {detailZones.length > 0 && (
        <div className="px-4 py-3 border-t border-gray-200 dark:border-slate-700">
          {!reveal && (
            <button
              type="button"
              aria-pressed={showDetails}
              onClick={() => setShowDetails((v) => !v)}
              className="text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200 hover:border-accent-400 aria-pressed:border-accent-500"
            >
              Regarder de plus près
            </button>
          )}
          {detailsOpen && (
            <dl className="mt-2 rounded-lg bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 px-3 py-2 text-sm space-y-1.5 leading-relaxed">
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
      )}
    </div>
  );
}
