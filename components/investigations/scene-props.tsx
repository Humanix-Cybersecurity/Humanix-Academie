// SPDX-License-Identifier: AGPL-3.0-or-later
// Dessins vectoriels des objets d'une scene d'enquete.
//
// Chaque objet est dessine autour de l'origine, dans le repere de la scene
// (160 x 100). `w` et `h` sont ses demi-dimensions : elles donnent la zone
// de clic et le cadre de marquage. Le dessin montre l'etat de l'objet (un
// ecran allume, un tiroir ouvert, une veste sans badge) : c'est a
// l'apprenant d'en tirer la conclusion, aucun libelle ne la donne.
//
// La palette est fixe : une scene est une image, elle ne change pas avec le
// theme de l'interface.

import type { ReactNode } from "react";
import type { Media, SceneKind } from "@/lib/investigations/types";

export type SceneItem = Extract<
  Media,
  { type: "photo-office-mockup" }
>["data"]["scene"][number];

type Prop = {
  w: number;
  h: number;
  draw: (item: SceneItem) => ReactNode;
};

const INK = "#334155";
const LINE = {
  stroke: INK,
  strokeWidth: 0.5,
  strokeLinejoin: "round",
} as const;
const FONT = "ui-sans-serif, system-ui, sans-serif";
const HAND = "'Comic Sans MS', 'Bradley Hand', cursive";

/** Coupe un texte en lignes d'au plus `max` caracteres, sans couper un mot. */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (current && (current + " " + word).length > max) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function Lines({
  text,
  max,
  size,
  x = 0,
  y = 0,
  fill = INK,
  anchor = "middle",
  weight = 600,
  family = FONT,
  limit = 3,
}: {
  text: string | undefined;
  max: number;
  size: number;
  x?: number;
  y?: number;
  fill?: string;
  anchor?: "start" | "middle";
  weight?: number;
  family?: string;
  limit?: number;
}) {
  if (!text) return null;
  const lines = wrapText(text, max).slice(0, limit);
  // Un mot plus long que la ligne (un mot de passe, un nom de reseau)
  // ne se coupe pas : on reduit le corps pour qu'il tienne.
  const longest = Math.max(...lines.map((l) => l.length));
  const fitted = longest > max ? (size * max) / longest : size;
  const top = y - ((lines.length - 1) * fitted * 1.15) / 2;
  return (
    <text
      x={x}
      fontSize={fitted}
      fontFamily={family}
      fontWeight={weight}
      fill={fill}
      textAnchor={anchor}
      dominantBaseline="middle"
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={top + i * fitted * 1.15}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

// Lignes grises qui figurent un texte qu'on ne lit pas.
function Scribble({
  x,
  y,
  w,
  n,
  gap = 1.6,
  color = "#94a3b8",
}: {
  x: number;
  y: number;
  w: number;
  n: number;
  gap?: number;
  color?: string;
}) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <line
          key={i}
          x1={x}
          x2={x + w * (i % 3 === 2 ? 0.6 : 1)}
          y1={y + i * gap}
          y2={y + i * gap}
          stroke={color}
          strokeWidth={0.5}
          strokeLinecap="round"
        />
      ))}
    </>
  );
}

function Person({
  jacket,
  shirt,
  tie,
  badge,
  hair,
  arm,
}: {
  jacket: string;
  shirt: string;
  tie?: string;
  badge?: boolean;
  hair: string;
  arm?: "out";
}) {
  return (
    <>
      {/* jambes */}
      <rect x={-4} y={6} width={3.4} height={12} rx={1} fill="#1e293b" />
      <rect x={0.6} y={6} width={3.4} height={12} rx={1} fill="#1e293b" />
      <ellipse cx={-2.4} cy={18.3} rx={2.6} ry={1} fill="#0f172a" />
      <ellipse cx={2.4} cy={18.3} rx={2.6} ry={1} fill="#0f172a" />
      {/* bras */}
      {arm === "out" ? (
        <path d="M4.5 -7 L13 -5 L13 -2.6 L4.5 -3.4 Z" fill={jacket} {...LINE} />
      ) : (
        <rect
          x={4.6}
          y={-8}
          width={2.6}
          height={13}
          rx={1.3}
          fill={jacket}
          {...LINE}
        />
      )}
      <rect
        x={-7.2}
        y={-8}
        width={2.6}
        height={13}
        rx={1.3}
        fill={jacket}
        {...LINE}
      />
      {arm === "out" && (
        <circle cx={13.6} cy={-3.8} r={1.4} fill="#f1c9a5" {...LINE} />
      )}
      {/* buste */}
      <path d="M-5 -9 Q0 -11 5 -9 L5 7 L-5 7 Z" fill={jacket} {...LINE} />
      <path d="M-1.6 -9.6 L0 -4 L1.6 -9.6 Z" fill={shirt} />
      {tie && (
        <path d="M-0.7 -8.6 L0.7 -8.6 L1 -2 L0 -0.6 L-1 -2 Z" fill={tie} />
      )}
      {badge && (
        <>
          <path
            d="M-1.6 -9.4 L2.6 -1.5 M1.6 -9.4 L2.6 -1.5"
            stroke="#2563eb"
            strokeWidth={0.5}
            fill="none"
          />
          <rect
            x={1}
            y={-1.6}
            width={3.4}
            height={4.4}
            rx={0.4}
            fill="#fff"
            {...LINE}
          />
          <rect x={1.6} y={-0.9} width={1.4} height={1.5} fill="#93c5fd" />
          <line
            x1={1.6}
            x2={3.8}
            y1={1.6}
            y2={1.6}
            stroke="#64748b"
            strokeWidth={0.4}
          />
        </>
      )}
      {/* tete */}
      <circle cx={0} cy={-14} r={4} fill="#f1c9a5" {...LINE} />
      <path
        d="M-4 -14.6 Q-3.6 -18.6 0 -18.4 Q3.8 -18.6 4 -14.6 Q1 -16.4 -4 -14.6 Z"
        fill={hair}
      />
      <circle cx={-1.4} cy={-13.6} r={0.35} fill={INK} />
      <circle cx={1.4} cy={-13.6} r={0.35} fill={INK} />
      <path
        d="M-1.4 -12 Q0 -10.9 1.4 -12"
        stroke={INK}
        strokeWidth={0.4}
        fill="none"
        strokeLinecap="round"
      />
    </>
  );
}

function Phone({ on }: { on: boolean }) {
  return (
    <g transform="rotate(8)">
      <rect
        x={-5}
        y={-9}
        width={10}
        height={18}
        rx={1.6}
        fill="#0f172a"
        {...LINE}
      />
      <rect
        x={-4.2}
        y={-7.6}
        width={8.4}
        height={15.2}
        rx={0.8}
        fill={on ? "#dbeafe" : "#1e293b"}
      />
      {on && (
        <>
          <rect
            x={-3.6}
            y={-5.6}
            width={7.2}
            height={3.6}
            rx={0.8}
            fill="#fff"
          />
          <circle cx={-2.6} cy={-3.8} r={0.7} fill="#22c55e" />
          <line
            x1={-1.4}
            x2={2.8}
            y1={-4.4}
            y2={-4.4}
            stroke="#64748b"
            strokeWidth={0.45}
          />
          <line
            x1={-1.4}
            x2={1.8}
            y1={-3.2}
            y2={-3.2}
            stroke="#94a3b8"
            strokeWidth={0.45}
          />
          <rect
            x={-3.6}
            y={-1.2}
            width={7.2}
            height={3.6}
            rx={0.8}
            fill="#fff"
          />
          <circle cx={-2.6} cy={0.6} r={0.7} fill="#ef4444" />
          <line
            x1={-1.4}
            x2={2.8}
            y1={0}
            y2={0}
            stroke="#64748b"
            strokeWidth={0.45}
          />
          <line
            x1={-1.4}
            x2={2.2}
            y1={1.2}
            y2={1.2}
            stroke="#94a3b8"
            strokeWidth={0.45}
          />
        </>
      )}
    </g>
  );
}

function Chair({ dx = 0, rot = 0 }: { dx?: number; rot?: number }) {
  return (
    <g transform={`translate(${dx} 0) rotate(${rot})`}>
      <rect
        x={-6}
        y={-9}
        width={12}
        height={9}
        rx={2.4}
        fill="#475569"
        {...LINE}
      />
      <rect x={-0.8} y={0} width={1.6} height={2} fill="#1e293b" />
      <ellipse cx={0} cy={3.4} rx={7} ry={2.6} fill="#64748b" {...LINE} />
      <rect x={-0.7} y={5.6} width={1.4} height={2.6} fill="#1e293b" />
      <path
        d="M-5 9 L0 8 L5 9"
        stroke="#1e293b"
        strokeWidth={0.9}
        fill="none"
        strokeLinecap="round"
      />
    </g>
  );
}

function Sticky({ text }: { text?: string }) {
  return (
    <g transform="rotate(-5)">
      <rect
        x={-8.5}
        y={-6.5}
        width={17}
        height={13}
        fill="#fde047"
        stroke="#ca8a04"
        strokeWidth={0.4}
      />
      <path d="M8.5 3.5 L8.5 6.5 L5.5 6.5 Z" fill="#eab308" />
      <Lines
        text={text}
        max={10}
        size={2.9}
        family={HAND}
        weight={700}
        fill="#422006"
      />
    </g>
  );
}

function Camera() {
  return (
    <>
      <path
        d="M-6 -4 L-6 -1 L-2 -1"
        stroke={INK}
        strokeWidth={0.9}
        fill="none"
      />
      <rect
        x={-3}
        y={-3}
        width={9}
        height={4.6}
        rx={1}
        fill="#e2e8f0"
        transform="rotate(14)"
        {...LINE}
      />
      <circle cx={5.4} cy={0.8} r={1.5} fill="#0f172a" />
      <circle cx={5.4} cy={0.8} r={0.5} fill="#ef4444" />
    </>
  );
}

function Laptop({ text }: { text?: string }) {
  return (
    <>
      <rect
        x={-13}
        y={-11}
        width={26}
        height={16.5}
        rx={1.2}
        fill="#1e293b"
        {...LINE}
      />
      <rect x={-12} y={-10} width={24} height={14.5} fill="#f8fafc" />
      <rect x={-12} y={-10} width={24} height={2.6} fill="#2563eb" />
      {text ? (
        <Lines text={text} max={22} size={1.9} y={-8.7} fill="#fff" limit={1} />
      ) : (
        <circle cx={-10.6} cy={-8.7} r={0.6} fill="#fff" />
      )}
      <rect x={-12} y={-7.4} width={6} height={11.9} fill="#e2e8f0" />
      <Scribble x={-11} y={-5.8} w={4} n={5} gap={1.8} />
      <Scribble x={-4.6} y={-5.8} w={15} n={2} color="#475569" />
      <Scribble x={-4.6} y={-1.6} w={15} n={4} gap={1.4} />
      <path
        d="M-15 5.5 L15 5.5 L17.5 10 L-17.5 10 Z"
        fill="#cbd5e1"
        {...LINE}
      />
      <rect x={-4} y={7.6} width={8} height={1.4} rx={0.4} fill="#94a3b8" />
    </>
  );
}

export const SCENE_PROPS: Record<SceneKind, Prop> = {
  laptop_unlocked: { w: 18, h: 12, draw: (it) => <Laptop text={it.text} /> },
  sticky_note_password: {
    w: 9.5,
    h: 8,
    draw: (it) => <Sticky text={it.text} />,
  },
  post_it_sensitive: { w: 9.5, h: 8, draw: (it) => <Sticky text={it.text} /> },
  paper_confidential: {
    w: 13,
    h: 10,
    draw: (it) => (
      <g transform="rotate(6)">
        <rect x={-11.5} y={-9} width={23} height={18} fill="#fff" {...LINE} />
        <rect x={-11.5} y={-9} width={23} height={3.2} fill="#fee2e2" />
        <Lines
          text={it.text}
          max={22}
          size={2.1}
          y={-5.4}
          fill="#b91c1c"
          weight={800}
          limit={2}
        />
        <Scribble x={-9.5} y={0} w={19} n={5} />
      </g>
    ),
  },
  phone_visible: { w: 6.5, h: 10, draw: () => <Phone on /> },
  phone_off: { w: 6.5, h: 10, draw: () => <Phone on={false} /> },
  open_drawer: {
    w: 14,
    h: 9,
    draw: () => (
      <>
        <rect x={-13} y={-8} width={26} height={5} fill="#92400e" {...LINE} />
        <path d="M-12 -3 L12 -3 L14 8 L-14 8 Z" fill="#b45309" {...LINE} />
        <path d="M-10.6 -1.6 L10.6 -1.6 L12 6.4 L-12 6.4 Z" fill="#451a03" />
        <rect x={-2.4} y={7} width={4.8} height={1.2} rx={0.5} fill="#fbbf24" />
        {/* badge au bout de son cordon */}
        <path
          d="M-9 0 Q-4 5 1 1.6"
          stroke="#2563eb"
          strokeWidth={0.7}
          fill="none"
        />
        <rect
          x={0}
          y={-0.6}
          width={8.4}
          height={5.6}
          rx={0.6}
          fill="#fff"
          transform="rotate(-8 4 2)"
          {...LINE}
        />
        <rect
          x={1.2}
          y={0.6}
          width={2.4}
          height={2.8}
          fill="#93c5fd"
          transform="rotate(-8 4 2)"
        />
        <line
          x1={4.6}
          x2={7.4}
          y1={1}
          y2={0.6}
          stroke="#64748b"
          strokeWidth={0.45}
        />
        <line
          x1={4.7}
          x2={7.5}
          y1={2.4}
          y2={2}
          stroke="#94a3b8"
          strokeWidth={0.45}
        />
        {/* stylo */}
        <rect
          x={-10}
          y={3.6}
          width={8}
          height={0.9}
          rx={0.4}
          fill="#e2e8f0"
          transform="rotate(10 -6 4)"
        />
      </>
    ),
  },
  trash_bin: {
    w: 8,
    h: 10,
    draw: () => (
      <>
        <path
          d="M-5 -9 L-1 -12 L2 -8.5 L5.5 -10.5 L5 -5 L-6 -5 Z"
          fill="#fff"
          {...LINE}
        />
        <line
          x1={-3}
          x2={0}
          y1={-8.6}
          y2={-8.2}
          stroke="#94a3b8"
          strokeWidth={0.4}
        />
        <line
          x1={1.6}
          x2={4}
          y1={-7.6}
          y2={-8}
          stroke="#94a3b8"
          strokeWidth={0.4}
        />
        <path d="M-7 -6 L7 -6 L5.4 9 L-5.4 9 Z" fill="#94a3b8" {...LINE} />
        <rect
          x={-7.6}
          y={-7}
          width={15.2}
          height={1.8}
          rx={0.6}
          fill="#64748b"
          {...LINE}
        />
        <path
          d="M-3.4 -2.6 L-2.8 6.4 M0 -2.6 L0 6.4 M3.4 -2.6 L2.8 6.4"
          stroke="#64748b"
          strokeWidth={0.5}
        />
      </>
    ),
  },
  window_view: {
    w: 15,
    h: 12,
    draw: () => (
      <>
        <rect
          x={-14}
          y={-11}
          width={28}
          height={22}
          fill="#bae6fd"
          {...LINE}
          strokeWidth={1.2}
        />
        <rect x={-13} y={3} width={5} height={8} fill="#94a3b8" />
        <rect x={-7} y={-1} width={6} height={12} fill="#64748b" />
        <rect x={1} y={2} width={5.4} height={9} fill="#94a3b8" />
        <rect x={7.4} y={-3} width={6} height={14} fill="#64748b" />
        <rect x={-5.6} y={1} width={1.2} height={1.2} fill="#fde68a" />
        <rect x={-3.6} y={4} width={1.2} height={1.2} fill="#fde68a" />
        <rect x={9} y={0} width={1.2} height={1.2} fill="#fde68a" />
        <rect x={11} y={4} width={1.2} height={1.2} fill="#fde68a" />
        <line x1={0} x2={0} y1={-11} y2={11} stroke={INK} strokeWidth={0.8} />
        <line x1={-14} x2={14} y1={-1} y2={-1} stroke={INK} strokeWidth={0.8} />
        <rect x={-15} y={11} width={30} height={1.4} fill="#e2e8f0" {...LINE} />
      </>
    ),
  },
  coffee_mug: {
    w: 5.5,
    h: 5.5,
    draw: (it) => (
      <>
        <path
          d="M3.6 -1.6 Q7 -1.6 7 0.8 Q7 3.2 3.6 2.8"
          stroke={INK}
          strokeWidth={0.9}
          fill="none"
        />
        <rect
          x={-4}
          y={-4}
          width={8}
          height={8.4}
          rx={1.2}
          fill="#0d9488"
          {...LINE}
        />
        <ellipse cx={0} cy={-4} rx={4} ry={1.1} fill="#422006" {...LINE} />
        <Lines
          text={it.text}
          max={8}
          size={1.7}
          y={0.8}
          fill="#fff"
          limit={1}
        />
      </>
    ),
  },
  office_chair: { w: 8.5, h: 10, draw: () => <Chair /> },
  desk_lamp: {
    w: 8,
    h: 12,
    draw: () => (
      <>
        <path d="M-1 -7 L11 10 L-9 10 Z" fill="#fef08a" opacity={0.45} />
        <ellipse cx={-4} cy={10} rx={5} ry={1.5} fill="#475569" {...LINE} />
        <path
          d="M-4 9.4 L2 -2 L-2 -9"
          stroke="#475569"
          strokeWidth={1}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M-5.6 -9.4 L1.6 -10.6 L2.6 -6.4 L-3 -5 Z"
          fill="#0f766e"
          {...LINE}
        />
      </>
    ),
  },
  badge_reader: {
    w: 6,
    h: 9,
    draw: () => (
      <>
        <rect
          x={-4.4}
          y={-8}
          width={8.8}
          height={16}
          rx={1.2}
          fill="#1e293b"
          {...LINE}
        />
        <circle cx={0} cy={-5.4} r={1} fill="#22c55e" />
        <rect
          x={-2.8}
          y={-2.4}
          width={5.6}
          height={3.8}
          rx={0.5}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={0.5}
        />
        <path
          d="M-1.6 3.6 Q0 2.4 1.6 3.6 M-2.6 5.2 Q0 3 2.6 5.2"
          stroke="#e2e8f0"
          strokeWidth={0.5}
          fill="none"
          strokeLinecap="round"
        />
      </>
    ),
  },
  open_door: {
    w: 13,
    h: 21,
    draw: () => (
      <>
        <rect
          x={-12}
          y={-20}
          width={24}
          height={40}
          fill="#fef9c3"
          {...LINE}
          strokeWidth={1.2}
        />
        <rect
          x={-12}
          y={-20}
          width={24}
          height={40}
          fill="#0ea5e9"
          opacity={0.08}
        />
        <path
          d="M-12 -20 L-2 -16 L-2 20 L-12 20 Z"
          fill="#7dd3fc"
          opacity={0.75}
          {...LINE}
        />
        <rect x={-4.4} y={-1} width={1.2} height={5} rx={0.6} fill="#475569" />
        <line x1={-12} x2={12} y1={20} y2={20} stroke={INK} strokeWidth={1} />
      </>
    ),
  },
  polite_holder: {
    w: 11,
    h: 20,
    draw: () => (
      <Person jacket="#0d9488" shirt="#f8fafc" badge hair="#7c2d12" arm="out" />
    ),
  },
  unbadged_intruder: {
    w: 9,
    h: 20,
    draw: () => (
      <Person jacket="#1e293b" shirt="#f8fafc" tie="#7f1d1d" hair="#292524" />
    ),
  },
  security_camera: { w: 8, h: 6, draw: () => <Camera /> },
  tailgate_notice: {
    w: 14,
    h: 9,
    draw: (it) => (
      <>
        <rect
          x={-13}
          y={-8}
          width={26}
          height={16}
          rx={0.8}
          fill="#fff"
          stroke="#dc2626"
          strokeWidth={1}
        />
        <Lines
          text={it.text}
          max={19}
          size={2.5}
          fill="#991b1b"
          weight={700}
          limit={4}
        />
      </>
    ),
  },
  loose_papers: {
    w: 14,
    h: 10,
    draw: () => (
      <>
        <g transform="rotate(-14)">
          <rect
            x={-12}
            y={-7}
            width={16}
            height={12}
            fill="#f8fafc"
            {...LINE}
          />
          <Scribble x={-10.4} y={-4.6} w={12} n={5} />
        </g>
        <g transform="rotate(9)">
          <rect x={-3} y={-8} width={15} height={12} fill="#fff" {...LINE} />
          <Scribble x={-1.4} y={-5.6} w={11.6} n={5} />
        </g>
        <path d="M-6 3 L2 1 L5 7 L-3 9 Z" fill="#f1f5f9" {...LINE} />
      </>
    ),
  },
  envelope_confidential: {
    w: 13,
    h: 9,
    draw: (it) => (
      <g transform="rotate(-7)">
        <rect x={-12} y={-8} width={24} height={16} fill="#e7cfa0" {...LINE} />
        <path d="M-12 -8 L0 1 L12 -8" fill="none" {...LINE} />
        <g transform="rotate(-6 0 3.6)">
          <rect
            x={-10}
            y={0.8}
            width={20}
            height={5.6}
            fill="none"
            stroke="#b91c1c"
            strokeWidth={0.6}
          />
          <Lines
            text={it.text}
            max={20}
            size={1.8}
            y={3.7}
            fill="#b91c1c"
            weight={800}
            limit={2}
          />
        </g>
      </g>
    ),
  },
  missing_shredder: {
    w: 11,
    h: 9,
    draw: () => (
      <>
        <rect x={-7} y={-8.6} width={14} height={4} fill="#fff" {...LINE} />
        <rect
          x={-10}
          y={-5}
          width={20}
          height={9}
          rx={1.2}
          fill="#cbd5e1"
          {...LINE}
        />
        <rect x={-7} y={0.6} width={14} height={1.2} fill="#475569" />
        <circle cx={7.4} cy={-2.6} r={0.7} fill="#22c55e" />
        <rect x={-6} y={4} width={12} height={4.4} fill="#f8fafc" {...LINE} />
      </>
    ),
  },
  id_card_thrown: {
    w: 11,
    h: 9,
    draw: (it) => (
      <g transform="rotate(11)">
        <rect x={-10} y={-8} width={20} height={16} fill="#f8fafc" {...LINE} />
        <rect
          x={-7.6}
          y={-5.4}
          width={15.2}
          height={9.6}
          rx={0.8}
          fill="#e2e8f0"
          stroke="#64748b"
          strokeWidth={0.4}
        />
        <rect x={-6.4} y={-4} width={4.4} height={5.4} fill="#94a3b8" />
        <circle cx={-4.2} cy={-2.2} r={1.1} fill="#e2e8f0" />
        <Scribble x={-0.8} y={-3.4} w={7} n={4} gap={1.5} color="#64748b" />
        <Lines
          text={it.text}
          max={18}
          size={1.8}
          y={6.2}
          fill="#475569"
          limit={1}
        />
      </g>
    ),
  },
  broken_lock: {
    w: 7,
    h: 8,
    draw: () => (
      <>
        <path
          d="M-1 -1 L-1 -4.6 Q-1 -7.6 2.4 -7.6 Q5.6 -7.6 5.6 -4.6"
          stroke="#64748b"
          strokeWidth={1.3}
          fill="none"
          strokeLinecap="round"
        />
        <rect
          x={-5.4}
          y={-1}
          width={8.8}
          height={7.6}
          rx={1}
          fill="#f59e0b"
          {...LINE}
        />
        <circle cx={-1} cy={2.2} r={1} fill="#78350f" />
        <rect x={-1.4} y={2.4} width={0.8} height={2.2} fill="#78350f" />
      </>
    ),
  },
  cups: {
    w: 10,
    h: 8,
    draw: () => (
      <>
        <path
          d="M-9 -3 L-4 -3 L-4.8 5 L-8.2 5 Z"
          fill="#fff"
          {...LINE}
          transform="rotate(-20 -6.5 1)"
        />
        <path d="M-2 -1 L3 -1 L2.2 7 L-1.2 7 Z" fill="#fecaca" {...LINE} />
        <g transform="rotate(70 5 1)">
          <rect
            x={2}
            y={-3}
            width={5}
            height={10}
            rx={1.6}
            fill="#bae6fd"
            opacity={0.9}
            {...LINE}
          />
          <rect x={3.4} y={-5} width={2.2} height={2.2} fill="#2563eb" />
        </g>
      </>
    ),
  },
  whiteboard: {
    w: 27,
    h: 15,
    draw: (it) => (
      <>
        <rect
          x={-26}
          y={-14}
          width={52}
          height={26}
          rx={0.8}
          fill="#fff"
          stroke="#94a3b8"
          strokeWidth={1.2}
        />
        <Lines
          text={it.text}
          max={34}
          size={2.7}
          y={-9.6}
          fill="#b91c1c"
          family={HAND}
          weight={700}
          limit={2}
        />
        <Scribble x={-22} y={-3.6} w={18} n={7} gap={2} color="#1e3a8a" />
        <Scribble x={3} y={-3.6} w={18} n={7} gap={2} color="#1e3a8a" />
        <rect x={-10} y={12} width={20} height={1.4} fill="#94a3b8" />
        <rect x={-7} y={11} width={5} height={1} fill="#b91c1c" />
        <rect x={0} y={11} width={5} height={1} fill="#1e3a8a" />
      </>
    ),
  },
  folder: {
    w: 13,
    h: 10,
    draw: (it) => (
      <g transform="rotate(-8)">
        <path
          d="M-12 -9 L-3 -9 L-1 -6.6 L12 -6.6 L12 9 L-12 9 Z"
          fill="#f59e0b"
          {...LINE}
        />
        <rect
          x={-9.6}
          y={-3.6}
          width={19.2}
          height={8}
          fill="#fff"
          stroke="#b45309"
          strokeWidth={0.4}
        />
        <Lines
          text={it.text}
          max={15}
          size={1.9}
          y={0.4}
          weight={700}
          limit={3}
        />
      </g>
    ),
  },
  usb_key: {
    w: 6,
    h: 4,
    draw: () => (
      <g transform="rotate(-18)">
        <rect
          x={-5}
          y={-1.8}
          width={7}
          height={3.6}
          rx={0.8}
          fill="#dc2626"
          {...LINE}
        />
        <rect
          x={2}
          y={-1.3}
          width={3.2}
          height={2.6}
          fill="#cbd5e1"
          {...LINE}
        />
        <rect x={2.9} y={-0.7} width={0.8} height={0.5} fill="#475569" />
        <rect x={2.9} y={0.2} width={0.8} height={0.5} fill="#475569" />
      </g>
    ),
  },
  notepad: {
    w: 10,
    h: 11,
    draw: (it) => (
      <g transform="rotate(5)">
        <rect x={-9} y={-10} width={18} height={20} fill="#fefce8" {...LINE} />
        <rect x={-9} y={-10} width={18} height={2.4} fill="#475569" />
        <Scribble x={-7} y={-5.6} w={14} n={2} />
        <Lines
          text={it.text}
          max={13}
          size={2.3}
          y={2.6}
          family={HAND}
          weight={700}
          fill="#1e3a8a"
          limit={3}
        />
      </g>
    ),
  },
  water_carafe: {
    w: 6.5,
    h: 9,
    draw: () => (
      <>
        <path
          d="M-5 -8 L-1.4 -8 L-1.4 -5 Q2 -2 2 2 L2 8 L-8 8 L-8 2 Q-8 -2 -5 -5 Z"
          fill="#e0f2fe"
          opacity={0.85}
          {...LINE}
        />
        <rect
          x={3.4}
          y={2.6}
          width={3.6}
          height={5.4}
          fill="#e0f2fe"
          opacity={0.85}
          {...LINE}
        />
      </>
    ),
  },
  chairs_moved: {
    w: 15,
    h: 10,
    draw: () => (
      <>
        <Chair dx={-7} rot={-16} />
        <Chair dx={7} rot={22} />
      </>
    ),
  },
  glass_wall: {
    w: 17,
    h: 15,
    draw: () => (
      <>
        <rect
          x={-16}
          y={-14}
          width={32}
          height={28}
          fill="#e0f2fe"
          {...LINE}
          strokeWidth={1}
        />
        <line
          x1={-5.4}
          x2={-5.4}
          y1={-14}
          y2={14}
          stroke={INK}
          strokeWidth={0.6}
        />
        <line
          x1={5.4}
          x2={5.4}
          y1={-14}
          y2={14}
          stroke={INK}
          strokeWidth={0.6}
        />
        {[-10.6, 0, 10.6].map((x) => (
          <g key={x} opacity={0.75}>
            <circle cx={x} cy={0} r={1.9} fill="#64748b" />
            <path d={`M${x - 3.2} 8 Q${x} 0.6 ${x + 3.2} 8 Z`} fill="#64748b" />
            <rect x={x - 4.4} y={8} width={8.8} height={1.4} fill="#94a3b8" />
          </g>
        ))}
        <path
          d="M-13 -11 L-9 -11 M-13 -9 L-11 -9"
          stroke="#fff"
          strokeWidth={0.7}
          strokeLinecap="round"
        />
      </>
    ),
  },
  barrier: {
    w: 17,
    h: 13,
    draw: () => (
      <>
        <rect
          x={-15}
          y={-2}
          width={6}
          height={14}
          rx={0.8}
          fill="#facc15"
          {...LINE}
        />
        <rect x={-13.6} y={1} width={3.2} height={3.4} fill="#1e293b" />
        <circle cx={-12} cy={7} r={0.8} fill="#22c55e" />
        <g transform="rotate(-32 -12 -1)">
          <rect
            x={-12}
            y={-2.2}
            width={30}
            height={2.6}
            rx={0.6}
            fill="#fff"
            {...LINE}
          />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={-9 + i * 7}
              y={-2.2}
              width={3.4}
              height={2.6}
              fill="#dc2626"
            />
          ))}
        </g>
      </>
    ),
  },
  car: {
    w: 16,
    h: 8,
    draw: () => (
      <>
        <path
          d="M-15 4 L-15 -0.6 Q-14.6 -2.4 -10 -2.8 L-6 -7 L5 -7 L9.6 -2.6 Q14.6 -2 15 1 L15 4 Z"
          fill="#9ca3af"
          {...LINE}
        />
        <path
          d="M-8.4 -3 L-5.2 -6 L-0.8 -6 L-0.8 -3 Z"
          fill="#dbeafe"
          {...LINE}
        />
        <path d="M0.4 -3 L0.4 -6 L4.4 -6 L7.6 -3 Z" fill="#dbeafe" {...LINE} />
        <circle cx={-2.6} cy={-4.4} r={1} fill="#475569" />
        <rect x={13.4} y={-0.6} width={1.6} height={1.4} fill="#fde68a" />
        <circle cx={-8.6} cy={4.4} r={2.8} fill="#1e293b" />
        <circle cx={-8.6} cy={4.4} r={1.1} fill="#94a3b8" />
        <circle cx={8.6} cy={4.4} r={2.8} fill="#1e293b" />
        <circle cx={8.6} cy={4.4} r={1.1} fill="#94a3b8" />
      </>
    ),
  },
  delivery_truck: {
    w: 18,
    h: 11,
    draw: (it) => (
      <>
        <rect
          x={-17}
          y={-10}
          width={23}
          height={17}
          rx={0.8}
          fill="#f8fafc"
          {...LINE}
        />
        <Lines
          text={it.text}
          max={14}
          size={2.4}
          x={-5.5}
          y={-2}
          fill="#0369a1"
          weight={800}
          limit={2}
        />
        <path
          d="M6 -5 L12 -5 L16.6 0 L16.6 7 L6 7 Z"
          fill="#0ea5e9"
          {...LINE}
        />
        <path
          d="M7.4 -3.6 L11.4 -3.6 L14.6 0 L7.4 0 Z"
          fill="#dbeafe"
          {...LINE}
        />
        <circle cx={-10} cy={7.6} r={3} fill="#1e293b" />
        <circle cx={-10} cy={7.6} r={1.1} fill="#94a3b8" />
        <circle cx={11} cy={7.6} r={3} fill="#1e293b" />
        <circle cx={11} cy={7.6} r={1.1} fill="#94a3b8" />
      </>
    ),
  },
  sign: {
    w: 13,
    h: 11,
    draw: (it) => (
      <>
        <rect x={-0.7} y={2} width={1.4} height={9} fill="#64748b" />
        <rect
          x={-12}
          y={-10}
          width={24}
          height={13}
          rx={1}
          fill="#1d4ed8"
          stroke="#fff"
          strokeWidth={0.7}
        />
        <Lines
          text={it.text}
          max={14}
          size={2.2}
          y={-3.5}
          fill="#fff"
          weight={700}
          limit={3}
        />
      </>
    ),
  },
  roundabout: {
    w: 13,
    h: 7,
    draw: () => (
      <>
        <ellipse cx={0} cy={0} rx={12} ry={6} fill="#6b7280" {...LINE} />
        <ellipse cx={0} cy={0} rx={6} ry={2.8} fill="#4ade80" {...LINE} />
        <path
          d="M-9.4 0.6 Q-9 -3.4 -3 -4.4"
          stroke="#fff"
          strokeWidth={0.6}
          fill="none"
          strokeDasharray="1.4 1.2"
        />
        <path
          d="M-3.6 -5.4 L-2 -4.4 L-3.8 -3.4"
          stroke="#fff"
          strokeWidth={0.6}
          fill="none"
        />
      </>
    ),
  },
  puddle: {
    w: 13,
    h: 5,
    draw: () => (
      <>
        <ellipse cx={-3} cy={1} rx={9} ry={2.6} fill="#93c5fd" opacity={0.8} />
        <ellipse
          cx={7}
          cy={2.4}
          rx={4.6}
          ry={1.4}
          fill="#93c5fd"
          opacity={0.8}
        />
        <path
          d="M-8 -4 L-9 -1.4 M-2 -4.6 L-3 -2 M4 -4 L3 -1.4 M9 -3 L8.2 -0.8"
          stroke="#60a5fa"
          strokeWidth={0.5}
          strokeLinecap="round"
        />
      </>
    ),
  },
  wifi_network: {
    w: 27,
    h: 4.6,
    draw: (it) => {
      const signal = it.signal ?? 3;
      return (
        <>
          <rect
            x={-27}
            y={-4.4}
            width={54}
            height={8.8}
            rx={1.4}
            fill="#fff"
            stroke="#cbd5e1"
            strokeWidth={0.4}
          />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={-24.6 + i * 1.7}
              y={1.8 - i * 1.3}
              width={1.1}
              height={1.2 + i * 1.3}
              fill={i < signal ? "#0f172a" : "#cbd5e1"}
            />
          ))}
          <Lines
            text={it.text}
            max={26}
            size={2.45}
            x={-16}
            anchor="start"
            limit={1}
          />
          {it.secured ? (
            <>
              <path
                d="M22 -0.6 L22 -1.8 Q22 -3.2 23.4 -3.2 Q24.8 -3.2 24.8 -1.8 L24.8 -0.6"
                stroke="#475569"
                strokeWidth={0.6}
                fill="none"
              />
              <rect
                x={21.2}
                y={-0.6}
                width={4.4}
                height={3.4}
                rx={0.5}
                fill="#475569"
              />
            </>
          ) : (
            <text
              x={23.4}
              y={0.2}
              fontSize={2}
              fontFamily={FONT}
              fill="#64748b"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              ouvert
            </text>
          )}
        </>
      );
    },
  },
  info_screen: {
    w: 21,
    h: 11,
    draw: (it) => (
      <>
        <rect
          x={-20}
          y={-10}
          width={40}
          height={19}
          rx={1}
          fill="#0f172a"
          {...LINE}
        />
        <rect x={-18.8} y={-8.8} width={37.6} height={16.6} fill="#1e3a8a" />
        <Lines
          text={it.text}
          max={26}
          size={2.7}
          y={-0.5}
          fill="#fff"
          weight={700}
          limit={4}
        />
        <rect x={-1} y={9} width={2} height={2} fill="#475569" />
      </>
    ),
  },
  backstage: {
    w: 12,
    h: 15,
    draw: (it) => (
      <>
        <rect x={-11} y={-14} width={22} height={28} fill="#7f1d1d" {...LINE} />
        {[-7, -3, 1, 5, 9].map((x) => (
          <line
            key={x}
            x1={x}
            x2={x}
            y1={-9.4}
            y2={14}
            stroke="#450a0a"
            strokeWidth={0.6}
          />
        ))}
        <rect x={-11} y={-14} width={22} height={4.6} fill="#1e293b" />
        <Lines
          text={it.text}
          max={14}
          size={2.3}
          y={-11.6}
          fill="#fff"
          weight={700}
          limit={1}
        />
        <g opacity={0.9}>
          <circle cx={-3.4} cy={2} r={1.8} fill="#f1c9a5" />
          <rect
            x={-5.8}
            y={4}
            width={4.8}
            height={10}
            rx={1.6}
            fill="#334155"
          />
          <circle cx={3.6} cy={3} r={1.8} fill="#e0ac7e" />
          <rect x={1.2} y={5} width={4.8} height={9} rx={1.6} fill="#0f766e" />
        </g>
      </>
    ),
  },
  crowd: {
    w: 21,
    h: 9,
    draw: () => (
      <>
        {[
          [-17, "#0ea5e9", "#f1c9a5"],
          [-11, "#f97316", "#e0ac7e"],
          [-5, "#64748b", "#f1c9a5"],
          [1, "#a855f7", "#c68642"],
          [7, "#16a34a", "#f1c9a5"],
          [13, "#e11d48", "#e0ac7e"],
          [18, "#334155", "#f1c9a5"],
        ].map(([x, body, skin], i) => (
          <g key={i} transform={`translate(${x} ${i % 2 ? 1.2 : 0})`}>
            <rect
              x={-2.6}
              y={-2}
              width={5.2}
              height={10}
              rx={2}
              fill={body as string}
              {...LINE}
            />
            <circle cx={0} cy={-5} r={2.4} fill={skin as string} {...LINE} />
          </g>
        ))}
      </>
    ),
  },
  kakemono: {
    w: 7,
    h: 17,
    draw: () => (
      <>
        <rect x={-6} y={-16} width={12} height={31} fill="#fff" {...LINE} />
        <rect x={-6} y={-16} width={12} height={6} fill="#7c3aed" />
        <circle cx={0} cy={-4} r={2.6} fill="#f59e0b" />
        <rect x={-4} y={1} width={8} height={2.6} fill="#0ea5e9" />
        <rect x={-4} y={5.4} width={8} height={2.6} fill="#10b981" />
        <rect x={-4} y={9.8} width={8} height={2.6} fill="#f43f5e" />
        <rect x={-7} y={15} width={14} height={1.4} rx={0.6} fill="#475569" />
      </>
    ),
  },
};
