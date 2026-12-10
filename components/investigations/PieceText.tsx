"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Rend les morceaux d'une zone de la piece (cf. lib/investigations/pieces.ts).
//
// Pendant l'enquete, un morceau cliquable ne dit rien de ce qu'il porte :
// indice, faux positif et passage anodin ont le meme aspect. Les couleurs
// n'arrivent qu'au debrief (`reveal`).
//
// Les morceaux sont des <span role="button"> et non des <button> : un
// bouton ne se coupe pas en fin de ligne, or un morceau peut etre une
// phrase entiere au milieu d'un paragraphe.

import type { Piece, PieceZone } from "@/lib/investigations/pieces";

export type PieceInteraction = {
  marked: ReadonlySet<string>;
  // true au debrief : plus de clic, les morceaux prennent leur couleur.
  reveal: boolean;
  // Au debrief : signaux trouves, ou qu'ils aient ete marques. Un signal
  // ancre a deux endroits est trouve des qu'un des deux est marque.
  foundIds?: ReadonlySet<string>;
  disabled?: boolean;
  onToggle: (piece: Piece) => void;
  // Survol ou focus d'un lien : sa cible reelle, ou null en sortant.
  onInspect?: (piece: Piece | null) => void;
};

type Props = PieceInteraction & {
  zone: PieceZone | undefined;
  // Classe appliquee aux morceaux qui sont des liens.
  linkClassName?: string;
};

export function pieceState(
  piece: Piece,
  marked: ReadonlySet<string>,
  reveal: boolean,
  foundIds?: ReadonlySet<string>,
): "idle" | "marked" | "found" | "false-positive" | "neutral" | "missed" {
  const isMarked = marked.has(piece.id);
  if (!reveal) return isMarked ? "marked" : "idle";
  if (isMarked) {
    if (piece.flagIds.length > 0) return "found";
    if (piece.distractorIds.length > 0) return "false-positive";
    return "neutral";
  }
  if (piece.flagIds.length === 0) return "idle";
  return piece.flagIds.every((id) => foundIds?.has(id)) ? "found" : "missed";
}

const STATE_CLASS: Record<ReturnType<typeof pieceState>, string> = {
  idle: "border-transparent",
  marked:
    "border-accent-500 bg-accent-100 dark:bg-accent-900/50 dark:border-accent-400",
  found:
    "border-emerald-500 bg-emerald-100 dark:bg-emerald-900/50 dark:border-emerald-400",
  "false-positive":
    "border-red-500 bg-red-100 dark:bg-red-900/50 dark:border-red-400",
  neutral:
    "border-gray-400 bg-gray-100 dark:bg-slate-800 dark:border-slate-500",
  missed:
    "border-dashed border-amber-500 bg-amber-50 dark:bg-amber-900/30 dark:border-amber-400",
};

const STATE_LABEL: Record<ReturnType<typeof pieceState>, string> = {
  idle: "",
  marked: "",
  found: "indice trouvé",
  "false-positive": "faux positif",
  neutral: "marqué sans raison",
  missed: "indice manqué",
};

export default function PieceText({
  zone,
  marked,
  reveal,
  foundIds,
  disabled,
  onToggle,
  onInspect,
  linkClassName = "",
}: Props) {
  if (!zone) return null;
  return (
    <>
      {zone.pieces.map((piece) => {
        if (!piece.clickable) return <span key={piece.id}>{piece.text}</span>;
        const state = pieceState(piece, marked, reveal, foundIds);
        const isLink = piece.realHref !== undefined;
        const base = `rounded border px-0.5 -mx-0.5 box-decoration-clone ${STATE_CLASS[state]} ${isLink ? linkClassName : ""}`;
        const inspect = isLink && onInspect ? onInspect : undefined;
        if (reveal) {
          return (
            <span
              key={piece.id}
              className={base}
              data-piece={piece.id}
              data-state={state}
            >
              {piece.text}
              {STATE_LABEL[state] && (
                <span className="sr-only"> ({STATE_LABEL[state]})</span>
              )}
            </span>
          );
        }
        const toggle = () => {
          if (!disabled) onToggle(piece);
        };
        return (
          <span
            key={piece.id}
            role="button"
            tabIndex={0}
            aria-pressed={state === "marked"}
            aria-disabled={disabled || undefined}
            data-piece={piece.id}
            data-state={state}
            onClick={toggle}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggle();
              }
            }}
            onMouseEnter={inspect ? () => inspect(piece) : undefined}
            onMouseLeave={inspect ? () => inspect(null) : undefined}
            onFocus={inspect ? () => inspect(piece) : undefined}
            onBlur={inspect ? () => inspect(null) : undefined}
            className={`${base} cursor-pointer transition-colors hover:bg-accent-50 dark:hover:bg-accent-950/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500`}
          >
            {piece.text}
          </span>
        );
      })}
    </>
  );
}
