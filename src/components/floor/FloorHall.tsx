import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement } from "react";

import type { TableStage } from "@/lib/floor";

/**
 * The café as a living isometric scene, like a cosy management game: two walls with windows, the
 * 20s sign and the coffee bar, warm pendant lights pooling on a wooden floor, and every table in
 * place with its chairs. Original anime guests sit, chat, laugh and sip; a waiter does rounds.
 * Each table tells its order's story: a waiter takes the order (بيطلبوا) → the ticket flies to
 * the bar (بيتحضّر) → the bar taps "تم التسليم" and the waiter brings the tray → paid, they leave.
 * One SVG drawn in code: no images to load, sharp on any screen, light on the cashier's tablet.
 */

export type HallTable = {
  label: string;
  /** Session id while busy; it keeps the same faces at the table. */
  id: string | null;
  seated: number[];
  leaving: number[];
  leavingId: string | null;
  total: string | null;
  minutes: number | null;
  stage: TableStage | null;
  /** Changes with every round, so the ticket and the tray animate again for a new round. */
  round: number;
};

// ---- isometric geometry: world units on the floor → screen pixels
const TW = 30; // half a tile's width
const TH = 15; // half a tile's height
const WALL = 150; // wall height in pixels
const CELL = 4.4; // floor units per table
const BAR_DEPTH = 4.2; // floor units kept for the bar along the back wall

type Pt = { x: number; y: number };

function layout(count: number) {
  const cols = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(count * 1.1))));
  const rows = Math.max(1, Math.ceil(count / cols));
  const W = cols * CELL + 1.6; // along x (back wall with the bar)
  const D = rows * CELL + BAR_DEPTH + 1.2; // along y (side wall with the windows)
  const ox = D * TW + 10; // screen x of the back corner
  const oy = WALL + 30;
  const iso = (x: number, y: number): Pt => ({ x: ox + (x - y) * TW, y: oy + (x + y) * TH });
  const width = (W + D) * TW + 20;
  const height = oy + (W + D) * TH + 40;
  return { cols, rows, W, D, iso, width, height };
}

const pts = (...p: Pt[]) => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");

/** A box standing on the floor: top, left face, right face. */
function IsoBox({
  iso,
  x,
  y,
  w,
  d,
  h,
  z = 0,
  top,
  left,
  right,
}: {
  iso: (x: number, y: number) => Pt;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  z?: number;
  top: string;
  left: string;
  right: string;
}) {
  const up = (p: Pt, k: number): Pt => ({ x: p.x, y: p.y - k });
  const a = iso(x, y);
  const b = iso(x + w, y);
  const c = iso(x + w, y + d);
  const e = iso(x, y + d);
  return (
    <g>
      <polygon points={pts(up(e, z), up(c, z), up(c, z + h), up(e, z + h))} fill={left} />
      <polygon points={pts(up(b, z), up(c, z), up(c, z + h), up(b, z + h))} fill={right} />
      <polygon points={pts(up(a, z + h), up(b, z + h), up(c, z + h), up(e, z + h))} fill={top} />
    </g>
  );
}

// ---- people (style B: cosy café game, chibi proportions, soft outlines)

const INK = "#5a3b2b"; // the outline colour for everything drawn in the scene

type Look = {
  hair: string;
  shine: string;
  eye: string;
  skin: string;
  top: string;
  trim: string;
  style: 0 | 1 | 2 | 3;
  acc?: "clip" | "beret" | "glasses" | "bow" | undefined;
};

/** Eight original regulars made for 20s (not from any show or game). */
const LOOKS: Look[] = [
  {
    hair: "#f08aa8",
    shine: "#ffd0dc",
    eye: "#7b4b9a",
    skin: "#ffe4d2",
    top: "#d9c6ec",
    trim: "#fff",
    style: 0,
    acc: "clip",
  },
  {
    hair: "#3a2b26",
    shine: "#7d6255",
    eye: "#4a3226",
    skin: "#f7d3b8",
    top: "#3c4f6e",
    trim: "#e9e2d0",
    style: 1,
  },
  {
    hair: "#f3cf73",
    shine: "#fff0c2",
    eye: "#3f7f4f",
    skin: "#ffe6d4",
    top: "#e9b949",
    trim: "#fff8e6",
    style: 3,
    acc: "bow",
  },
  {
    hair: "#7a4a2a",
    shine: "#c48b5e",
    eye: "#6a3d1e",
    skin: "#f3c8a6",
    top: "#f2ead8",
    trim: "#7c9a6d",
    style: 2,
    acc: "beret",
  },
  {
    hair: "#2c3e6e",
    shine: "#6f85c4",
    eye: "#2c3e6e",
    skin: "#ffe4d2",
    top: "#f4efe4",
    trim: "#2c3e6e",
    style: 0,
    acc: "bow",
  },
  {
    hair: "#d9d6d2",
    shine: "#ffffff",
    eye: "#5a6470",
    skin: "#f7d3b8",
    top: "#33363d",
    trim: "#9aa0a8",
    style: 1,
  },
  {
    hair: "#c45a2c",
    shine: "#f09a6c",
    eye: "#7a3a18",
    skin: "#ffe1cc",
    top: "#7c9a6d",
    trim: "#fff",
    style: 3,
    acc: "beret",
  },
  {
    hair: "#1f1a1a",
    shine: "#5d5352",
    eye: "#3a2a2a",
    skin: "#d8a27e",
    top: "#a5574a",
    trim: "#f2ead8",
    style: 2,
    acc: "glasses",
  },
];

// Hair, drawn around a head centred at (0, -46) with radius 17.
const HAIR_BACK_PATH = [
  // long, past the shoulders
  "M-19 -48 Q-21 -70 0 -70 Q21 -70 19 -48 L21 -18 Q14 -12 9 -20 L-9 -20 Q-14 -12 -21 -18 Z",
  // short and fluffy
  "M-18 -46 Q-20 -69 0 -69 Q20 -69 18 -46 L17 -35 L-17 -35 Z",
  // rounded bob
  "M-19 -46 Q-21 -70 0 -70 Q21 -70 19 -46 L20 -30 Q12 -25 7 -31 L-7 -31 Q-12 -25 -20 -30 Z",
  // side ponytail
  "M-18 -46 Q-20 -69 0 -69 Q20 -69 18 -46 L16 -37 L-16 -37 Z",
];
const HAIR_FRONT_PATH = [
  // soft side-swept bangs with long locks
  "M-18 -46 Q-19 -68 0 -68 Q19 -68 18 -46 L16 -40 Q14 -50 9 -54 Q5 -47 1 -55 Q-4 -48 -7 -56 Q-12 -49 -16 -40 Z M-18 -46 L-19 -26 Q-15 -24 -14 -30 L-14 -46 Z M18 -46 L19 -26 Q15 -24 14 -30 L14 -46 Z",
  // fluffy short bangs
  "M-18 -44 Q-21 -60 -12 -66 Q-4 -72 6 -68 Q18 -66 19 -50 L18 -44 Q15 -51 11 -51 L9 -47 Q6 -53 2 -52 L0 -47 Q-3 -53 -7 -52 L-9 -47 Q-12 -52 -15 -50 Z",
  // straight fringe bob
  "M-19 -46 Q-20 -68 0 -68 Q20 -68 19 -46 L16 -48 L16 -53 L-16 -53 L-16 -48 Z M-19 -46 L-19 -31 L-14 -33 L-14 -48 Z M19 -46 L19 -31 L14 -33 L14 -48 Z",
  // swept fringe with a parting
  "M-18 -46 Q-19 -68 0 -68 Q19 -68 18 -46 Q13 -55 4 -58 Q0 -53 -4 -57 Q-13 -53 -18 -46 Z",
];

/** Chibi eyes: big dark ovals with two catch-lights, or happy ^ ^ arcs while laughing. */
function Eyes({ look, happy }: { look: Look; happy: boolean }) {
  if (happy)
    return (
      <g className="iso-eyes-happy">
        <path
          d="M-10.5 -43 Q-6.5 -49 -2.5 -43"
          stroke={INK}
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M2.5 -43 Q6.5 -49 10.5 -43"
          stroke={INK}
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
      </g>
    );
  return (
    <g className="iso-eyes">
      {[-6.5, 6.5].map((x) => (
        <g key={x} transform={`translate(${x} -44)`}>
          <ellipse cx="0" cy="0" rx="3.6" ry="4.6" fill="#2d1f24" />
          <ellipse cx="0" cy="2" rx="2.6" ry="2" fill={look.eye} opacity=".9" />
          <circle cx="1.3" cy="-1.7" r="1.5" fill="#fff" />
          <circle cx="-1.2" cy="1.8" r=".6" fill="#fff" />
        </g>
      ))}
    </g>
  );
}

function Hair({ look, back }: { look: Look; back: boolean }) {
  return (
    <>
      <path
        d={HAIR_BACK_PATH[look.style]}
        fill={look.hair}
        stroke={INK}
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {look.style === 3 && (
        <path
          className="iso-tail"
          d="M12 -64 Q28 -66 26 -48 Q25 -34 18 -28 Q20 -44 13 -54 Z"
          fill={look.hair}
          stroke={INK}
          strokeWidth="1.3"
        />
      )}
      {back && (
        <>
          <circle cx="0" cy="-48" r="18" fill={look.hair} stroke={INK} strokeWidth="1.3" />
          <path
            d="M-12 -58 Q0 -65 12 -58"
            stroke={look.shine}
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
            opacity=".8"
          />
        </>
      )}
    </>
  );
}

function Accessory({ look }: { look: Look }) {
  if (look.acc === "beret")
    return (
      <g>
        <ellipse cx="2" cy="-66" rx="20" ry="7" fill={look.trim} stroke={INK} strokeWidth="1.3" />
        <circle cx="2" cy="-73" r="2" fill={look.trim} stroke={INK} strokeWidth="1" />
      </g>
    );
  if (look.acc === "bow")
    return (
      <g transform="translate(-11 -62)">
        <path
          d="M0 0 L-7 -5 L-7 5 Z M0 0 L7 -5 L7 5 Z"
          fill="#e85d75"
          stroke={INK}
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <circle r="2" fill="#e85d75" stroke={INK} strokeWidth="1" />
      </g>
    );
  if (look.acc === "clip")
    return (
      <g transform="translate(10 -58) rotate(-25)">
        <rect
          x="-4.5"
          y="-1.6"
          width="9"
          height="3.2"
          rx="1.6"
          fill="#ffd166"
          stroke={INK}
          strokeWidth=".8"
        />
        <circle cx="4.5" cy="0" r="2.4" fill="#ff7aa2" stroke={INK} strokeWidth=".8" />
      </g>
    );
  if (look.acc === "glasses")
    return (
      <g stroke={INK} strokeWidth="1.3" fill="rgba(255,255,255,.25)">
        <circle cx="-6.5" cy="-44" r="5.5" />
        <circle cx="6.5" cy="-44" r="5.5" />
        <path d="M-1 -44 L1 -44" />
      </g>
    );
  return null;
}

/** An original chibi guest, seated, facing us (or seen from behind on the near chairs). */
function Person({
  cast,
  back = false,
  habit = 0,
  cup = false,
}: {
  cast: number;
  back?: boolean;
  habit?: number;
  cup?: boolean;
}) {
  const c = LOOKS[cast % LOOKS.length]!;
  const happy = habit === 2; // the laughers close their eyes: ^ ^
  return (
    <g className={`iso-person habit-${habit}`}>
      <ellipse cx="0" cy="1" rx="15" ry="5" fill="rgba(90,59,43,.22)" />
      {/* a chunky sweater with a collar */}
      <path
        d="M-14 0 Q-16 -24 0 -29 Q16 -24 14 0 Z"
        fill={c.top}
        stroke={INK}
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M4 -28 Q15 -23 13.5 -1 L6 -1 Q9 -15 4 -28 Z" fill="rgba(90,59,43,.14)" />
      {!back && (
        <>
          <path
            d="M-6 -28 Q0 -21 6 -28 Q0 -24 -6 -28 Z"
            fill={c.trim}
            stroke={INK}
            strokeWidth="1"
          />
          {!cup && (
            <>
              <path
                d="M-13 -14 Q-15 -5 -8 -4"
                stroke={c.top}
                strokeWidth="6.5"
                fill="none"
                strokeLinecap="round"
              />
              <circle cx="-7.5" cy="-4" r="3" fill={c.skin} stroke={INK} strokeWidth="1" />
            </>
          )}
        </>
      )}
      {cup && !back && (
        <g className="iso-arm">
          <path
            d="M12 -19 Q16 -10 7 -10"
            stroke={c.top}
            strokeWidth="6.5"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M0.5 -18 h9 v7 q0 3 -3 3 h-3 q-3 0 -3 -3 Z"
            fill="#fff"
            stroke={INK}
            strokeWidth="1"
          />
          <ellipse cx="5" cy="-18" rx="4.5" ry="1.3" fill="#8a5232" />
          <circle cx="7.5" cy="-10" r="3" fill={c.skin} stroke={INK} strokeWidth="1" />
        </g>
      )}
      {/* head */}
      <g className="iso-head">
        <Hair look={c} back={back} />
        {!back && (
          <>
            <rect x="-4" y="-33" width="8" height="6" rx="3" fill={c.skin} />
            {/* round chibi face */}
            <path
              d="M-16 -48 Q-16 -64 0 -64 Q16 -64 16 -48 Q16 -35 8 -31 Q3 -29 0 -29 Q-3 -29 -8 -31 Q-16 -35 -16 -48 Z"
              fill={c.skin}
              stroke={INK}
              strokeWidth="1.3"
            />
            <Eyes look={c} happy={happy} />
            <ellipse cx="-10.5" cy="-37.5" rx="3.4" ry="1.8" fill="#ff8a95" opacity=".55" />
            <ellipse cx="10.5" cy="-37.5" rx="3.4" ry="1.8" fill="#ff8a95" opacity=".55" />
            {happy ? (
              <path
                className="iso-mouth"
                d="M-3.5 -36 Q0 -30.5 3.5 -36 Z"
                fill="#c4473f"
                stroke={INK}
                strokeWidth="1"
                strokeLinejoin="round"
              />
            ) : (
              <path
                className="iso-mouth"
                d="M-2.5 -35.5 Q0 -33 2.5 -35.5"
                stroke={INK}
                strokeWidth="1.3"
                fill="none"
                strokeLinecap="round"
              />
            )}
            <path
              d={HAIR_FRONT_PATH[c.style]}
              fill={c.hair}
              stroke={INK}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path
              d="M-10 -62 Q-4 -65.5 3 -64.5"
              stroke={c.shine}
              strokeWidth="2.6"
              fill="none"
              strokeLinecap="round"
              opacity=".9"
            />
            <Accessory look={c} />
          </>
        )}
        {back && c.acc === "beret" && <Accessory look={c} />}
      </g>
    </g>
  );
}

/** The 20s waiter: white shirt, black waistcoat and long apron, a red bow tie; tray or notepad. */
function Waiter({ tray = false, pad = false }: { tray?: boolean; pad?: boolean }) {
  return (
    <g className="iso-waiter">
      <ellipse cx="0" cy="1" rx="11" ry="4" fill="rgba(90,59,43,.25)" />
      <rect
        className="iso-leg-a"
        x="-6.5"
        y="-15"
        width="5.5"
        height="15"
        rx="2.7"
        fill="#2b2b33"
        stroke={INK}
        strokeWidth="1"
      />
      <rect
        className="iso-leg-b"
        x="1"
        y="-15"
        width="5.5"
        height="15"
        rx="2.7"
        fill="#2b2b33"
        stroke={INK}
        strokeWidth="1"
      />
      <path
        d="M-12 -13 Q-13 -37 0 -40 Q13 -37 12 -13 Z"
        fill="#fbfaf6"
        stroke={INK}
        strokeWidth="1.3"
      />
      <path
        d="M-9 -35 Q-10 -22 -9 -13 L9 -13 Q10 -22 9 -35 L4 -38 L0 -30 L-4 -38 Z"
        fill="#2b2b33"
      />
      <path d="M-10 -22 L10 -22 L11 -4 L-11 -4 Z" fill="#2b2b33" stroke={INK} strokeWidth="1" />
      <path
        d="M-3.8 -39 L0 -37.2 L3.8 -39 L3.8 -35 L0 -37.2 L-3.8 -35 Z"
        fill="#d64545"
        stroke={INK}
        strokeWidth=".8"
      />
      {tray && (
        <g className="iso-tray">
          <path
            d="M9 -32 Q16 -38 15 -46"
            stroke="#fbfaf6"
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
          />
          <ellipse cx="16" cy="-47" rx="13" ry="3.6" fill="#cfd3d6" stroke={INK} strokeWidth="1" />
          <path
            d="M7 -56 h6 v6 q0 2 -2 2 h-2 q-2 0 -2 -2 Z"
            fill="#fff"
            stroke={INK}
            strokeWidth=".8"
          />
          <path
            d="M17 -57 h6 v7 q0 2 -2 2 h-2 q-2 0 -2 -2 Z"
            fill="#fff"
            stroke={INK}
            strokeWidth=".8"
          />
          <ellipse cx="10" cy="-56" rx="3" ry=".9" fill="#8a5232" />
          <ellipse cx="20" cy="-57" rx="3" ry=".9" fill="#8a5232" />
        </g>
      )}
      {pad && (
        <g className="iso-pad">
          <rect
            x="4"
            y="-33"
            width="11"
            height="14"
            rx="1.5"
            fill="#fffbe8"
            stroke={INK}
            strokeWidth="1"
          />
          <path d="M6.5 -29 h6 M6.5 -26 h6 M6.5 -23 h4" stroke="#9a8a60" strokeWidth=".9" />
          <path
            className="iso-pencil"
            d="M16 -36 L11 -24"
            stroke="#e0a030"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      )}
      <g transform="translate(0 -12)">
        <rect x="-4" y="-33" width="8" height="6" rx="3" fill="#f7d3b8" />
        <path
          d="M-15 -48 Q-15 -63 0 -63 Q15 -63 15 -48 Q15 -36 8 -32 Q3 -30 0 -30 Q-3 -30 -8 -32 Q-15 -36 -15 -48 Z"
          fill="#f7d3b8"
          stroke={INK}
          strokeWidth="1.3"
        />
        <path
          d="M-10 -44 Q-6.5 -49 -3 -44 M3 -44 Q6.5 -49 10 -44"
          stroke={INK}
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <ellipse cx="-10" cy="-38.5" rx="3" ry="1.6" fill="#ff8a95" opacity=".5" />
        <ellipse cx="10" cy="-38.5" rx="3" ry="1.6" fill="#ff8a95" opacity=".5" />
        <path d="M-3 -37 Q0 -32.5 3 -37 Z" fill="#c4473f" stroke={INK} strokeWidth=".9" />
        <path
          d="M-16 -46 Q-19 -62 -9 -67 Q0 -71 9 -67 Q18 -62 16 -46 Q13 -54 8 -55 L6 -50 L3 -56 L0 -51 L-3 -56 L-6 -50 L-9 -55 Q-13 -53 -16 -46 Z"
          fill="#2a211e"
          stroke={INK}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <path
          d="M-8 -64 Q-2 -67 4 -66"
          stroke="#6b5a52"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

// ---- chairs and tables

const CUSHION = ["#7c9a6d", "#6e8f63", "#86a777", "#7c9a6d"];

function Chair({ at, color, facing }: { at: Pt; color: string; facing: "front" | "back" }) {
  // A wooden café chair with a green cushion; its back is on the far side of whoever sits on it.
  const wood = "#a8714a";
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <ellipse cx="0" cy="2" rx="14" ry="5" fill="rgba(90,59,43,.2)" />
      <path
        d="M-10 1 V-11 M10 1 V-11 M-5 4 V-9 M5 4 V-9"
        stroke="#6e4428"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {facing === "front" && (
        <g>
          <rect
            x="-12"
            y="-38"
            width="24"
            height="25"
            rx="5"
            fill={wood}
            stroke={INK}
            strokeWidth="1.3"
          />
          <rect x="-8" y="-34" width="16" height="5" rx="2" fill="#c08a5e" />
        </g>
      )}
      <ellipse cx="0" cy="-11" rx="13" ry="6" fill={wood} stroke={INK} strokeWidth="1.3" />
      <ellipse cx="0" cy="-13" rx="10.5" ry="4.5" fill={color} stroke={INK} strokeWidth="1" />
      {facing === "back" && (
        <g>
          <rect
            x="-12"
            y="-32"
            width="24"
            height="20"
            rx="5"
            fill={wood}
            stroke={INK}
            strokeWidth="1.3"
          />
          <rect x="-8" y="-28" width="16" height="4" rx="2" fill="#c08a5e" />
        </g>
      )}
    </g>
  );
}

const STAGE_TEXT: Record<TableStage, { ar: string; en: string; color: string }> = {
  ordering: { ar: "بيطلبوا 📝", en: "Ordering 📝", color: "#3b6fd6" },
  preparing: { ar: "بيتحضّر ☕", en: "Preparing ☕", color: "#e08a1e" },
  served: { ar: "تم التسليم ✓", en: "Served ✓", color: "#21915a" },
};

function Pill({
  x,
  y,
  text,
  bg,
  fg = "#fff",
  className,
  ar,
}: {
  x: number;
  y: number;
  text: string;
  bg: string;
  fg?: string;
  className?: string;
  ar: boolean;
}) {
  const w = Math.max(40, text.length * 7.2 + 18);
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={className}>
        <rect x={-w / 2} y="-11" width={w} height="22" rx="11" fill={bg} filter="url(#iso-soft)" />
        <text
          x="0"
          y="4.5"
          textAnchor="middle"
          fontSize="12"
          fontWeight="800"
          fill={fg}
          direction={ar ? "rtl" : "ltr"}
          fontFamily="system-ui, sans-serif"
        >
          {text}
        </text>
      </g>
    </g>
  );
}

// ---- the hall

export function FloorHall({
  tables,
  canTap,
  onTap,
  onQuickPay,
  ar,
}: {
  tables: HallTable[];
  canTap: boolean;
  onTap: (t: HallTable) => void;
  /** Rest the mouse on a busy table (or long-press it on a tablet) for a one-tap "close & pay". */
  onQuickPay?: ((t: HallTable) => void) | undefined;
  ar: boolean;
}) {
  // The busy table showing the quick "close & pay" card.
  const [peek, setPeek] = useState<string | null>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const pressTimer = useRef<number | undefined>(undefined);
  const longPressed = useRef(false);
  useEffect(
    () => () => {
      window.clearTimeout(leaveTimer.current);
      window.clearTimeout(pressTimer.current);
    },
    [],
  );
  const canPeek = (t: HallTable) => Boolean(canTap && onQuickPay && t.id && t.total);
  const showPeek = (t: HallTable) => {
    window.clearTimeout(leaveTimer.current);
    setPeek(canPeek(t) ? t.label : null);
  };
  const hidePeekSoon = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setPeek(null), 400);
  };
  const pressStart = (t: HallTable) => (e: PointerEvent) => {
    if (e.pointerType === "mouse" || !canPeek(t)) return;
    longPressed.current = false;
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      setPeek(t.label);
    }, 450);
  };
  const pressEnd = () => window.clearTimeout(pressTimer.current);
  const L = layout(tables.length);
  const { iso, W, D, cols, width, height } = L;
  const barBusy = tables.some((t) => t.stage === "preparing");
  const barSpot = iso(W / 2, 2.6); // where the waiter picks up and the ticket lands
  const door = iso(0.6, D - 1.6);
  const tableAt = (i: number) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { x: 1.2 + col * CELL + CELL / 2, y: BAR_DEPTH + 0.6 + row * CELL + CELL / 2 };
  };
  // the waiter's round: along the aisle in front of the bar, then down the side, and back
  const aisleA = iso(1.2, BAR_DEPTH);
  const aisleB = iso(W - 0.8, BAR_DEPTH);
  const aisleC = iso(W - 0.8, D - 1.5);
  const waiterCss = `
@keyframes iso-round {
  0% { transform: translate(${aisleA.x}px, ${aisleA.y}px) scaleX(1) }
  40% { transform: translate(${aisleB.x}px, ${aisleB.y}px) scaleX(1) }
  62% { transform: translate(${aisleC.x}px, ${aisleC.y}px) scaleX(-1) }
  64% { transform: translate(${aisleC.x}px, ${aisleC.y}px) scaleX(-1) }
  86% { transform: translate(${aisleB.x}px, ${aisleB.y}px) scaleX(-1) }
  100% { transform: translate(${aisleA.x}px, ${aisleA.y}px) scaleX(-1) }
}`;

  // floor: warm cream tiles in a soft checker
  const planks: ReactElement[] = [];
  for (let y = 0; y < Math.ceil(D); y++) {
    for (let x = 0; x < Math.ceil(W); x++) {
      const x2 = Math.min(x + 1, W);
      const y2 = Math.min(y + 1, D);
      planks.push(
        <polygon
          key={`${x}-${y}`}
          points={pts(iso(x, y), iso(x2, y), iso(x2, y2), iso(x, y2))}
          fill={(x + y) % 2 ? "#f1d8b2" : "#f6e3c4"}
          stroke="#e2c294"
          strokeWidth=".8"
        />,
      );
    }
  }

  const tap = (t: HallTable) => canTap && onTap(t);
  const onKey = (t: HallTable) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      tap(t);
    }
  };

  // depth order: farther tables first
  const order = tables
    .map((t, i) => ({ t, i, p: tableAt(i) }))
    .sort((a, b) => a.p.x + a.p.y - (b.p.x + b.p.y));

  // a rectangle drawn flat on a wall: u along the wall (floor units), v up from the floor (pixels)
  const wq = (side: "back" | "side", u: number, v: number, w: number, h: number) => {
    const at = (uu: number, vv: number) => {
      const p = side === "back" ? iso(uu, 0) : iso(0, D - uu);
      return { x: p.x, y: p.y - vv };
    };
    return pts(at(u, v), at(u + w, v), at(u + w, v + h), at(u, v + h));
  };
  const windows = Array.from(
    { length: Math.max(1, Math.floor((D - 3.5) / 4)) },
    (_, k) => 3.4 + k * 4,
  );
  const signAt = { x: iso(W * 0.5, 0).x, y: iso(W * 0.5, 0).y - 126 };

  return (
    <div className={`iso-hall ${barBusy ? "bar-busy" : ""}`} dir="ltr">
      <style>{ISO_CSS + waiterCss}</style>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label={ar ? "الصالة" : "Café floor"}
      >
        <defs>
          <filter id="iso-soft" x="-20%" y="-40%" width="140%" height="180%">
            <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#5a3b2b" floodOpacity=".3" />
          </filter>
          <radialGradient id="iso-pool">
            <stop offset="0" stopColor="#fff3c4" stopOpacity=".7" />
            <stop offset="1" stopColor="#fff3c4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="iso-outside" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e8f6ff" />
            <stop offset=".55" stopColor="#cfe9c4" />
            <stop offset="1" stopColor="#8fbf7c" />
          </linearGradient>
          <linearGradient id="iso-beam" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fffbe6" stopOpacity=".55" />
            <stop offset="1" stopColor="#fffbe6" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="iso-wood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d9a171" />
            <stop offset="1" stopColor="#b07a4f" />
          </linearGradient>
          <radialGradient id="iso-glow">
            <stop offset="0" stopColor="#ffe9a8" stopOpacity=".9" />
            <stop offset="1" stopColor="#ffe9a8" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* walls: cream plaster, a sage-green wainscot on the bar wall, tall windows on the side */}
        <polygon
          points={pts(
            iso(0, 0),
            iso(W, 0),
            { x: iso(W, 0).x, y: iso(W, 0).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="#fbf1de"
        />
        <polygon
          points={pts(
            iso(0, 0),
            iso(0, D),
            { x: iso(0, D).x, y: iso(0, D).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="#f3e2c4"
        />
        <polygon points={wq("back", 0, WALL - 10, W, 10)} fill="#c99a6b" />
        <polygon points={wq("side", 0, WALL - 10, D, 10)} fill="#b98a5c" />
        <polygon points={wq("back", 0, 0, W, 50)} fill="#86a777" />
        <polygon points={wq("back", 0, 48, W, 5)} fill="#f8ecd4" />
        {Array.from({ length: Math.floor(W / 0.8) }, (_, k) => (
          <polygon key={`wb${k}`} points={wq("back", 0.4 + k * 0.8, 4, 0.06, 40)} fill="#6e8f63" />
        ))}
        <polygon points={wq("side", 0, 0, D, 22)} fill="#a8714a" />
        <polygon points={wq("side", 0, 20, D, 4)} fill="#f8ecd4" />
        {/* tall windows with a garden outside, and the sunlight they pour on the floor */}
        {windows.map((u, k) => (
          <g key={`w${k}`}>
            <polygon
              points={pts(
                iso(0.2, D - u - 3),
                iso(0.2, D - u),
                iso(4.6, D - u - 1.2),
                iso(4.6, D - u - 4.2),
              )}
              fill="url(#iso-beam)"
              className="iso-beam"
            />
            <polygon points={wq("side", u - 0.15, 24, 3.3, 112)} fill="#6e4428" />
            <polygon points={wq("side", u, 28, 3, 104)} fill="url(#iso-outside)" />
            <g className="iso-cloud" style={{ animationDelay: `${k * -5}s` }}>
              <polygon points={wq("side", u + 0.4, 112, 0.9, 8)} fill="#fff" opacity=".95" />
              <polygon points={wq("side", u + 0.6, 118, 0.6, 6)} fill="#fff" opacity=".95" />
            </g>
            <polygon points={wq("side", u + 0.2, 28, 1, 30)} fill="#7fb36b" opacity=".85" />
            <polygon points={wq("side", u + 1.6, 28, 1.2, 40)} fill="#6aa35a" opacity=".85" />
            <polygon points={wq("side", u + 1.45, 28, 0.1, 104)} fill="#6e4428" />
            <polygon points={wq("side", u, 78, 3, 2.5)} fill="#6e4428" />
            <polygon points={wq("side", u - 0.3, 24, 3.6, 5)} fill="#c99a6b" />
          </g>
        ))}
        {/* hanging vines along the top of the window wall */}
        {Array.from({ length: Math.floor(D / 2.2) }, (_, k) => {
          const top = iso(0, D - 0.8 - k * 2.2);
          return (
            <g key={`vine${k}`} transform={`translate(${top.x} ${top.y - WALL + 10})`}>
              <g className="iso-leaves">
                {[0, 1, 2, 3, 4].map((j) => (
                  <ellipse
                    key={j}
                    cx={(j % 2) * 5 - 2}
                    cy={j * 7}
                    rx="5"
                    ry="3.6"
                    fill={j % 2 ? "#6aa35a" : "#86bf72"}
                    stroke={INK}
                    strokeWidth=".8"
                  />
                ))}
              </g>
            </g>
          );
        })}
        {/* the bar wall: chalk menu, shelves of cups, the 20s plaque, framed prints */}
        <polygon points={wq("back", W * 0.04, 62, 2.4, 70)} fill="#6e4428" />
        <polygon points={wq("back", W * 0.04 + 0.15, 66, 2.1, 62)} fill="#34413a" />
        {[0, 1, 2, 3, 4].map((k) => (
          <polygon
            key={`mb${k}`}
            points={wq("back", W * 0.04 + 0.4, 116 - k * 10, 1.5 - (k % 2) * 0.4, 2.5)}
            fill="#f3ead8"
            opacity=".75"
          />
        ))}
        {[0, 1].map((r) => (
          <g key={`sh${r}`}>
            <polygon points={wq("back", W * 0.28, 70 + r * 30, W * 0.44, 4)} fill="#a8714a" />
            {Array.from({ length: Math.floor((W * 0.44) / 0.55) }, (_, k) => (
              <polygon
                key={k}
                points={wq("back", W * 0.28 + 0.2 + k * 0.55, 74 + r * 30, 0.32, 9 - ((k + r) % 3))}
                fill={
                  (k + r) % 4 === 0
                    ? "#86a777"
                    : (k + r) % 4 === 1
                      ? "#f2ead8"
                      : (k + r) % 4 === 2
                        ? "#ffffff"
                        : "#d9a171"
                }
              />
            ))}
          </g>
        ))}
        <polygon points={wq("back", W * 0.8, 92, 2.4, 34)} fill="#8a5a36" />
        <polygon points={wq("back", W * 0.8 + 0.12, 95, 2.16, 28)} fill="#a8714a" />
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontWeight="900"
          fontSize="22"
          fill="#fbf1de"
          transform={`translate(${iso(W * 0.8 + 1.2, 0).x} ${iso(W * 0.8 + 1.2, 0).y - 100}) skewY(${(Math.atan2(TH, TW) * 180) / Math.PI})`}
        >
          20s
        </text>
        <polygon points={wq("back", W * 0.8 + 0.3, 56, 0.9, 26)} fill="#c99a6b" />
        <polygon points={wq("back", W * 0.8 + 0.38, 59, 0.74, 20)} fill="#9cc6d9" />
        <polygon points={wq("back", W * 0.8 + 1.4, 60, 0.8, 22)} fill="#c99a6b" />
        <polygon points={wq("back", W * 0.8 + 1.48, 63, 0.64, 16)} fill="#f2b8a2" />
        {/* the entrance, on the window wall near the front */}
        <polygon points={wq("side", 0.5, 0, 2, 100)} fill="#6e4428" />
        <polygon points={wq("side", 0.65, 0, 1.7, 92)} fill="#7c9a6d" />
        <polygon points={wq("side", 0.8, 40, 1.4, 44)} fill="url(#iso-outside)" />

        {/* floor */}
        <g>{planks}</g>

        {/* the bar: back counter, barista, the long counter with a green espresso machine, cakes, stools */}
        <IsoBox
          iso={iso}
          x={W * 0.26}
          y={0.15}
          w={W * 0.48}
          d={0.8}
          h={40}
          top="#f6ead3"
          left="#8a5a36"
          right="#a8714a"
        />
        <IsoBox
          iso={iso}
          x={W * 0.6}
          y={0.25}
          w={0.9}
          d={0.6}
          h={22}
          z={40}
          top="#4a4a52"
          left="#2b2b33"
          right="#3a3a42"
        />
        <g
          transform={`translate(${iso(W * 0.5, 1.5).x} ${iso(W * 0.5, 1.5).y})`}
          className="iso-barista"
        >
          <Person cast={2} />
        </g>
        <IsoBox
          iso={iso}
          x={W * 0.24}
          y={2}
          w={W * 0.52}
          d={1.1}
          h={46}
          top="#f8eedb"
          left="#6e8f63"
          right="#86a777"
        />
        {Array.from({ length: Math.floor((W * 0.52) / 0.7) }, (_, k) => {
          const a = iso(W * 0.24 + 0.35 + k * 0.7, 3.1);
          return (
            <path key={`bp${k}`} d={`M${a.x} ${a.y - 4} v-34`} stroke="#5f7f55" strokeWidth="1.4" />
          );
        })}
        <IsoBox
          iso={iso}
          x={W * 0.3}
          y={2.15}
          w={1.5}
          d={0.75}
          h={26}
          z={46}
          top="#d9dde0"
          left="#4f7d5c"
          right="#5f8f6a"
        />
        <g
          transform={`translate(${iso(W * 0.3 + 0.75, 2.55).x} ${iso(W * 0.3 + 0.75, 2.55).y - 74})`}
        >
          <rect className="iso-steam" x="-4" y="-6" width="4" height="14" rx="2" fill="#fff" />
          <rect
            className="iso-steam"
            x="4"
            y="-6"
            width="4"
            height="14"
            rx="2"
            fill="#fff"
            style={{ animationDelay: "1s" }}
          />
          <circle className="iso-machine-light" cx="12" cy="16" r="2.4" />
        </g>
        <IsoBox
          iso={iso}
          x={W * 0.58}
          y={2.1}
          w={1.8}
          d={0.9}
          h={24}
          z={46}
          top="rgba(235,248,255,.7)"
          left="rgba(205,230,245,.55)"
          right="rgba(220,240,252,.6)"
        />
        {[0, 1, 2, 3].map((k) => {
          const p = iso(W * 0.58 + 0.3 + k * 0.42, 2.55);
          return (
            <g key={`cake${k}`} transform={`translate(${p.x} ${p.y - 56})`}>
              <ellipse
                cx="0"
                cy="2"
                rx="6"
                ry="3"
                fill={["#f6c2d0", "#7a4a2a", "#f7e3a1", "#f6c2d0"][k]}
                stroke={INK}
                strokeWidth=".7"
              />
              <rect
                x="-6"
                y="-3"
                width="12"
                height="5"
                fill={["#f6c2d0", "#7a4a2a", "#f7e3a1", "#f6c2d0"][k]}
              />
              <ellipse cx="0" cy="-3" rx="6" ry="3" fill="#fff8ee" stroke={INK} strokeWidth=".7" />
              <circle cx="0" cy="-4.5" r="1.4" fill="#d64545" />
            </g>
          );
        })}
        {[0.34, 0.46, 0.58, 0.7].map((f, k) => {
          const p = iso(W * f, 3.6);
          return (
            <g key={`stool${k}`} transform={`translate(${p.x} ${p.y})`}>
              <ellipse cx="0" cy="2" rx="9" ry="3.5" fill="rgba(90,59,43,.2)" />
              <path
                d="M0 0 V-22 M-6 0 L0 -10 L6 0"
                stroke="#6e4428"
                strokeWidth="2.2"
                fill="none"
                strokeLinecap="round"
              />
              <ellipse
                cx="0"
                cy="-23"
                rx="9"
                ry="4"
                fill="#a8714a"
                stroke={INK}
                strokeWidth="1.2"
              />
            </g>
          );
        })}
        {/* brass pendant lamps over the bar */}
        {[0.32, 0.5, 0.68].map((f, k) => {
          const p = iso(W * f, 2.5);
          const y = p.y - 120;
          return (
            <g key={`lamp${k}`}>
              <path d={`M${p.x} ${y - 80} V${y}`} stroke="#5a3b2b" strokeWidth="1.2" />
              <circle
                cx={p.x}
                cy={y + 6}
                r="26"
                fill="url(#iso-glow)"
                className="iso-pool"
                style={{ animationDelay: `${k * -1.4}s` }}
              />
              <path
                d={`M${p.x - 11} ${y + 8} Q${p.x} ${y - 10} ${p.x + 11} ${y + 8} Z`}
                fill="#d9a441"
                stroke={INK}
                strokeWidth="1.2"
              />
              <ellipse cx={p.x} cy={y + 9} rx="5" ry="2.4" fill="#fff6c9" />
            </g>
          );
        })}

        {/* warm light over the dining area */}
        {Array.from({ length: cols }, (_, k) => {
          const f = iso(1.2 + k * CELL + CELL / 2, BAR_DEPTH + 0.6 + CELL / 2);
          return (
            <ellipse
              key={k}
              cx={f.x}
              cy={f.y}
              rx="120"
              ry="60"
              fill="url(#iso-pool)"
              className="iso-pool"
              style={{ animationDelay: `${k * -1.2}s` }}
            />
          );
        })}

        {/* plants and the entrance */}
        <Plant at={iso(0.7, D - 3.2)} tall />
        <Plant at={iso(W - 0.7, 0.8)} tall />
        <Plant at={iso(W - 0.7, D - 0.8)} />
        <Plant at={iso(0.7, BAR_DEPTH - 0.6)} tall />
        <g transform={`translate(${door.x} ${door.y})`}>
          <ellipse
            cx="0"
            cy="0"
            rx="30"
            ry="13"
            fill="#c9a27a"
            stroke={INK}
            strokeWidth="1"
            opacity=".8"
          />
          <Pill x={0} y={-112} text={ar ? "المدخل" : "Entrance"} bg="#7c9a6d" ar={ar} />
        </g>

        {/* tables, far to near */}
        {order.map(({ t, i, p }) => {
          const c = iso(p.x, p.y);
          const busy = Boolean(t.id);
          const stage = t.stage;
          const seatsW = [
            { dx: -1.3, dy: 0, far: true },
            { dx: 0, dy: -1.3, far: true },
            { dx: 1.3, dy: 0, far: false },
            { dx: 0, dy: 1.3, far: false },
          ].map((s) => ({ ...s, p: iso(p.x + s.dx, p.y + s.dy) }));
          const style = {
            "--door-x": `${door.x - c.x}px`,
            "--door-y": `${door.y - c.y}px`,
            "--bar-x": `${barSpot.x - c.x}px`,
            "--bar-y": `${barSpot.y - c.y}px`,
          } as CSSProperties;
          const guest = (k: number) => t.seated[k];
          const renderGuest = (k: number, far: boolean, at: Pt) => {
            const g = guest(k);
            if (g == null) return null;
            return (
              <g key={`${t.id}-${k}`} transform={`translate(${at.x - c.x} ${at.y - c.y - 10})`}>
                <g className="iso-in" style={{ animationDelay: `${k * 0.3}s` }}>
                  <Person
                    cast={g}
                    back={!far}
                    habit={(g + k) % 4}
                    cup={stage === "served" && far}
                  />
                </g>
              </g>
            );
          };
          return (
            <g
              key={t.label}
              className={`iso-table ${busy ? "is-busy" : ""} ${canTap ? "can-tap" : ""}`}
              transform={`translate(${c.x} ${c.y})`}
              style={style}
              role="button"
              tabIndex={canTap ? 0 : -1}
              aria-label={
                busy
                  ? ar
                    ? `ترابيزة ${t.label}: اضغط للطلب`
                    : `Table ${t.label}: tap to order`
                  : ar
                    ? `ترابيزة ${t.label}: اضغط عشان تقعّد زباين`
                    : `Table ${t.label}: tap to seat guests`
              }
              onClick={() => {
                // A long-press opened the quick card; don't also open the bill.
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                tap(t);
              }}
              onKeyDown={onKey(t)}
              onMouseEnter={() => showPeek(t)}
              onMouseLeave={hidePeekSoon}
              onPointerDown={pressStart(t)}
              onPointerUp={pressEnd}
              onPointerCancel={pressEnd}
              onPointerLeave={pressEnd}
              onContextMenu={(e) => canPeek(t) && e.preventDefault()}
            >
              <ellipse
                cx="0"
                cy="4"
                rx="88"
                ry="44"
                fill="#8fb0c4"
                stroke={INK}
                strokeWidth="1.2"
              />
              <ellipse cx="0" cy="4" rx="68" ry="33" fill="#f3e9d6" />
              <ellipse
                cx="0"
                cy="4"
                rx="70"
                ry="34"
                fill="none"
                stroke="#c76b5a"
                strokeWidth="2"
                strokeDasharray="6 5"
              />
              <ellipse
                cx="0"
                cy="4"
                rx="58"
                ry="28"
                fill="none"
                stroke="#8fb0c4"
                strokeWidth="1.5"
              />
              <ellipse className="iso-hit" cx="0" cy="-10" rx="92" ry="62" fill="transparent" />
              {/* far chairs and the guests on them */}
              {seatsW
                .filter((s) => s.far)
                .map((s, k) => (
                  <g key={`fc${k}`}>
                    <Chair
                      at={{ x: s.p.x - c.x, y: s.p.y - c.y }}
                      color={CUSHION[(i + k) % 4]!}
                      facing="front"
                    />
                    {renderGuest(k, true, s.p)}
                  </g>
                ))}
              {/* the table */}
              <ellipse cx="0" cy="6" rx="34" ry="13" fill="rgba(90,59,43,.22)" />
              <rect
                x="-4"
                y="-22"
                width="8"
                height="26"
                fill="#3d2c22"
                stroke={INK}
                strokeWidth="1"
              />
              <ellipse cx="0" cy="3" rx="16" ry="6" fill="#3d2c22" stroke={INK} strokeWidth="1" />
              <ellipse
                cx="0"
                cy="-20"
                rx="44"
                ry="21"
                fill="#9a6440"
                stroke={INK}
                strokeWidth="1.3"
              />
              <ellipse
                cx="0"
                cy="-24"
                rx="44"
                ry="21"
                fill="url(#iso-wood)"
                stroke={INK}
                strokeWidth="1.3"
              />
              <ellipse cx="-8" cy="-28" rx="22" ry="8" fill="#fff" opacity=".12" />
              {busy && (
                <ellipse
                  cx="0"
                  cy="-24"
                  rx="47"
                  ry="23"
                  fill="none"
                  stroke="#ffd166"
                  strokeWidth="3"
                  className="iso-glow"
                />
              )}
              {stage === "served" &&
                t.seated.slice(0, 4).map((_, k) => (
                  <g
                    key={`cup${t.round}-${k}`}
                    className="iso-cup"
                    style={{ animationDelay: `${2.2 + k * 0.12}s` }}
                    transform={`translate(${-18 + k * 12} ${-26 + (k % 2) * 6})`}
                  >
                    <ellipse cx="0" cy="3" rx="5" ry="2" fill="#ddd" />
                    <rect x="-3.5" y="-4" width="7" height="7" rx="1.5" fill="#fff" />
                    <ellipse cx="0" cy="-4" rx="3.5" ry="1.3" fill="#6b3f20" />
                    <rect
                      className="iso-steam small"
                      x="-1"
                      y="-14"
                      width="2"
                      height="8"
                      rx="1"
                      fill="#fff"
                      style={{ animationDelay: `${k * 0.6}s` }}
                    />
                  </g>
                ))}
              <text
                x="0"
                y="-19"
                textAnchor="middle"
                fontSize="16"
                fontWeight="900"
                fill="#5a2f12"
                fontFamily="system-ui, sans-serif"
              >
                {t.label}
              </text>
              {/* near chairs and the guests on them, seen from behind */}
              {seatsW
                .filter((s) => !s.far)
                .map((s, k) => (
                  <g key={`nc${k}`}>
                    <Chair
                      at={{ x: s.p.x - c.x, y: s.p.y - c.y }}
                      color={CUSHION[(i + k + 2) % 4]!}
                      facing="back"
                    />
                    {renderGuest(k + 2, false, s.p)}
                  </g>
                ))}
              {/* leaving guests */}
              {t.leaving.slice(0, 4).map((g, k) => {
                const s = seatsW[k]!;
                return (
                  <g
                    key={`${t.leavingId}-out-${k}`}
                    transform={`translate(${s.p.x - c.x} ${s.p.y - c.y - 10})`}
                  >
                    <g className="iso-out" style={{ animationDelay: `${0.9 + k * 0.25}s` }}>
                      <Person cast={g} />
                    </g>
                  </g>
                );
              })}

              {/* the order's story */}
              {stage === "ordering" && (
                <g transform="translate(58 -4)">
                  <g className="iso-come">
                    <Waiter pad />
                  </g>
                </g>
              )}
              {stage === "preparing" && (
                <g key={`ticket-${t.round}`} className="iso-ticket">
                  <rect
                    x="-8"
                    y="-60"
                    width="16"
                    height="20"
                    rx="2"
                    fill="#fffbe8"
                    stroke="#c9b98a"
                  />
                  <path d="M-5 -54 h10 M-5 -50 h10 M-5 -46 h6" stroke="#9a8a60" strokeWidth="1" />
                </g>
              )}
              {stage === "served" && (
                <g key={`tray-${t.round}`} transform="translate(56 0)">
                  <g className="iso-deliver">
                    <Waiter tray />
                  </g>
                </g>
              )}
              {t.leaving.length > 0 && (
                <Pill
                  key={`paid-${t.leavingId}`}
                  x={0}
                  y={-122}
                  text={ar ? "تم الدفع 💵" : "Paid 💵"}
                  bg="#ffd166"
                  fg="#3b2416"
                  className="iso-paid"
                  ar={ar}
                />
              )}

              {busy && t.total && (
                <Pill
                  x={0}
                  y={-100}
                  text={`${t.total}${t.minutes != null ? ` · ${t.minutes}${ar ? "د" : "m"}` : ""}`}
                  bg="#fff6e0"
                  fg="#7a2e0e"
                  ar={ar}
                />
              )}
              {stage && (
                <Pill
                  key={`st-${stage}-${t.round}`}
                  x={0}
                  y={36}
                  text={ar ? STAGE_TEXT[stage].ar : STAGE_TEXT[stage].en}
                  bg={STAGE_TEXT[stage].color}
                  className="iso-stage"
                  ar={ar}
                />
              )}
              {!busy && (
                <Pill
                  x={0}
                  y={42}
                  text={ar ? "فاضية · اضغط للجلوس" : "free · tap to seat"}
                  bg="#fffaf0"
                  fg="#8a5a36"
                  ar={ar}
                />
              )}
            </g>
          );
        })}

        {/* the roaming waiter */}
        <g className="iso-roam">
          <Waiter tray />
        </g>
      </svg>

      {/* quick close & pay: shows while the mouse rests on a busy table (long-press on tablets) */}
      {(() => {
        const hit = order.find((o) => o.t.label === peek);
        if (!hit || !onQuickPay || !canPeek(hit.t)) return null;
        const c = iso(hit.p.x, hit.p.y);
        return (
          <div
            className="iso-peek"
            dir={ar ? "rtl" : "ltr"}
            style={{ left: `${(c.x / width) * 100}%`, top: `${((c.y - 70) / height) * 100}%` }}
            onMouseEnter={() => window.clearTimeout(leaveTimer.current)}
            onMouseLeave={hidePeekSoon}
          >
            <div className="iso-peek-head">
              <span>
                {ar ? "ترابيزة" : "Table"} <b>{hit.t.label}</b>
              </span>
              <button
                type="button"
                className="iso-peek-x"
                aria-label={ar ? "اقفل" : "Close"}
                onClick={() => setPeek(null)}
              >
                ✕
              </button>
            </div>
            <div className="iso-peek-total">{hit.t.total}</div>
            <button
              type="button"
              className="iso-peek-pay"
              onClick={() => {
                setPeek(null);
                onQuickPay(hit.t);
              }}
            >
              {ar ? "اقفل الحساب واقبض 💵" : "Close & pay 💵"}
            </button>
          </div>
        );
      })()}
    </div>
  );
}

function Plant({ at, tall = false }: { at: Pt; tall?: boolean }) {
  const h = tall ? 50 : 32;
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <ellipse cx="0" cy="2" rx="15" ry="5.5" fill="rgba(90,59,43,.22)" />
      <path
        d="M-12 0 L-10 -20 L10 -20 L12 0 Z"
        fill="#d98a52"
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect
        x="-12"
        y="-23"
        width="24"
        height="5"
        rx="2"
        fill="#c4733d"
        stroke={INK}
        strokeWidth="1.2"
      />
      <g className="iso-leaves">
        {[
          [-12, -0.45, -30, "#6aa35a"],
          [12, -0.5, 30, "#7fb36b"],
          [-6, -0.8, -12, "#86bf72"],
          [7, -0.85, 14, "#6aa35a"],
          [0, -1, 0, "#7fb36b"],
        ].map(([dx, f, r, col], k) => (
          <ellipse
            key={k}
            cx={dx as number}
            cy={-22 + h * (f as number)}
            rx="8"
            ry={h * 0.32}
            fill={col as string}
            stroke={INK}
            strokeWidth="1"
            transform={`rotate(${r as number} ${dx as number} ${-22 + h * (f as number)})`}
          />
        ))}
      </g>
    </g>
  );
}

const ISO_CSS = `
.iso-peek { position: absolute; z-index: 5; transform: translate(-50%, -100%); min-width: 190px; padding: 10px 12px 12px;
  border-radius: 16px; background: #fffaf0; color: #3b2416; box-shadow: 0 14px 30px -10px rgba(0,0,0,.6);
  font-family: system-ui, sans-serif; animation: iso-peek .18s ease-out both; }
.iso-peek::after { content: ""; position: absolute; left: 50%; bottom: -7px; width: 14px; height: 14px; background: #fffaf0;
  transform: translateX(-50%) rotate(45deg); }
@keyframes iso-peek { from { opacity: 0; transform: translate(-50%, -90%) } to { opacity: 1; transform: translate(-50%, -100%) } }
.iso-peek-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
.iso-peek-x { border: 0; background: transparent; color: #9a7b63; font-size: 14px; cursor: pointer; padding: 2px 4px; }
.iso-peek-total { font-size: 24px; font-weight: 900; color: #7a2e0e; margin: 2px 0 8px; text-align: center; }
.iso-peek-pay { position: relative; z-index: 1; width: 100%; border: 0; border-radius: 12px; padding: 10px 12px; cursor: pointer;
  background: #16a34a; color: #fff; font-weight: 800; font-size: 15px; }
.iso-peek-pay:hover { background: #15803d; }
.iso-hall { position: relative; width: 100%; border-radius: 1.5rem; overflow: hidden;
  background: radial-gradient(ellipse at 50% 10%, #fff6e6, #ecd3ac 80%); box-shadow: 0 20px 40px -24px rgba(90,59,43,.6); }
.iso-beam { animation: iso-beam 7s ease-in-out infinite; }
@keyframes iso-beam { 0%,100% { opacity: .9 } 50% { opacity: .55 } }
.iso-hall svg { display: block; }
.iso-table { cursor: default; outline: none; }
.iso-table.can-tap { cursor: pointer; }
.iso-table.can-tap:hover > :not(.iso-hit), .iso-table:focus-visible > :not(.iso-hit) { filter: brightness(1.12); }
.iso-table:focus-visible .iso-hit { stroke: #ffd166; stroke-width: 3; }
.iso-glow { animation: iso-glow 2.4s ease-in-out infinite; }
@keyframes iso-glow { 0%,100% { opacity: .9 } 50% { opacity: .35 } }
.iso-pool { animation: iso-pool 5s ease-in-out infinite; mix-blend-mode: screen; }
@keyframes iso-pool { 0%,100% { opacity: .9 } 50% { opacity: .65 } }
.iso-cloud { animation: iso-cloud 18s linear infinite; }
@keyframes iso-cloud { 0%,100% { transform: translate(0,0) } 50% { transform: translate(26px,-13px) } }
.iso-steam { transform-box: fill-box; transform-origin: bottom; animation: iso-steam 2.2s ease-out infinite; opacity: 0; }
.iso-hall.bar-busy .iso-steam { animation-duration: 1s; }
@keyframes iso-steam { 0% { transform: translateY(6px) scaleY(.5); opacity: 0 } 30% { opacity: .85 } 100% { transform: translateY(-14px) translateX(3px) scaleY(1.2); opacity: 0 } }
.iso-machine-light { fill: #4cd964; }
.iso-hall.bar-busy .iso-machine-light { fill: #ffb020; animation: iso-blink .6s steps(2) infinite; }
@keyframes iso-blink { 50% { opacity: .25 } }
.iso-barista .iso-person { animation: iso-work 3s ease-in-out infinite; }
.iso-hall.bar-busy .iso-barista .iso-person { animation-duration: .8s; }
@keyframes iso-work { 0%,100% { transform: translateX(-6px) rotate(-3deg) } 50% { transform: translateX(6px) rotate(3deg) } }
.iso-leaves { transform-box: fill-box; transform-origin: bottom; animation: iso-sway 6s ease-in-out infinite; }
@keyframes iso-sway { 0%,100% { transform: rotate(-2deg) } 50% { transform: rotate(2deg) } }

/* people */
.iso-person, .iso-head, .iso-arm { transform-box: fill-box; }
.iso-head { transform-origin: 50% 100%; }
.iso-arm { transform-origin: 80% 10%; }
.habit-0 .iso-head { animation: iso-chat 2.8s ease-in-out infinite; }
.habit-1 .iso-head { animation: iso-nod 3.4s ease-in-out infinite; }
.habit-2 { animation: iso-laugh 2.2s ease-in-out infinite; }
.habit-3 .iso-head { animation: iso-chat 4.2s ease-in-out infinite reverse; }
.iso-arm { animation: iso-sip 4s ease-in-out infinite; }
.iso-eyes { animation: iso-blink-eyes 4.5s infinite; transform-box: fill-box; transform-origin: center; }
@keyframes iso-chat { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-7deg) } 50% { transform: rotate(5deg) } 75% { transform: rotate(-3deg) } }
@keyframes iso-nod { 0%,55%,100% { transform: translateY(0) } 65% { transform: translateY(2px) } 75% { transform: translateY(0) } 85% { transform: translateY(2px) } }
@keyframes iso-laugh { 0%,100% { transform: translateY(0) } 20% { transform: translateY(-3px) } 40% { transform: translateY(0) } 60% { transform: translateY(-2px) } }
@keyframes iso-sip { 0%,60%,100% { transform: rotate(0) } 70%,88% { transform: rotate(-40deg) translate(-2px,-4px) } }
@keyframes iso-blink-eyes { 0%,92%,100% { transform: scaleY(1) } 95% { transform: scaleY(.1) } }
.iso-in { animation: iso-walk-in 1.8s cubic-bezier(.3,.7,.4,1) both; }
.iso-out { animation: iso-walk-out 2.2s ease-in both; }
@keyframes iso-walk-in { 0% { transform: translate(var(--door-x), var(--door-y)); opacity: 0 } 8% { opacity: 1 } 85% { transform: translate(0,-5px) } 100% { transform: translate(0,0); opacity: 1 } }
@keyframes iso-walk-out { 0% { transform: translate(0,0); opacity: 1 } 15% { transform: translate(0,-8px) } 90% { opacity: 1 } 100% { transform: translate(var(--door-x), var(--door-y)); opacity: 0 } }

/* the waiter */
.iso-waiter { animation: iso-step .45s ease-in-out infinite; }
.iso-leg-a, .iso-leg-b { transform-box: fill-box; transform-origin: top; animation: iso-leg .45s ease-in-out infinite; }
.iso-leg-b { animation-direction: reverse; }
@keyframes iso-step { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-2.5px) } }
@keyframes iso-leg { 0%,100% { transform: rotate(14deg) } 50% { transform: rotate(-14deg) } }
.iso-roam { animation: iso-round 26s linear infinite; }
.iso-come { animation: iso-come 1.8s ease-out 1.2s both; }
.iso-come .iso-waiter { animation: none; }
.iso-come .iso-leg-a, .iso-come .iso-leg-b { animation: none; }
.iso-pencil { transform-box: fill-box; transform-origin: top; animation: iso-write .5s ease-in-out infinite; }
@keyframes iso-write { 0%,100% { transform: rotate(0) } 50% { transform: rotate(-16deg) } }
@keyframes iso-come { 0% { transform: translate(var(--bar-x), var(--bar-y)); opacity: 0 } 12% { opacity: 1 } 100% { transform: translate(0,0); opacity: 1 } }
.iso-ticket { animation: iso-fly 1.8s cubic-bezier(.4,0,.6,1) .2s both; }
@keyframes iso-fly { 0% { transform: translate(0,0) scale(1); opacity: 1 } 70% { opacity: 1 } 100% { transform: translate(var(--bar-x), calc(var(--bar-y) - 40px)) scale(.4); opacity: 0 } }
.iso-deliver { animation: iso-deliver 3.6s ease-in-out both; }
@keyframes iso-deliver { 0% { transform: translate(var(--bar-x), var(--bar-y)); opacity: 0 } 6% { opacity: 1 } 55% { transform: translate(0,0) }
  78% { transform: translate(0,0); opacity: 1 } 100% { transform: translate(calc(var(--bar-x) * .4), calc(var(--bar-y) * .4)); opacity: 0 } }
.iso-cup { transform-box: fill-box; transform-origin: bottom; animation: iso-pop .35s cubic-bezier(.3,1.6,.5,1) both; }
.iso-stage { animation: iso-pop .4s cubic-bezier(.3,1.6,.5,1) both; transform-box: fill-box; transform-origin: center; }
@keyframes iso-pop { 0% { transform: scale(0) } 100% { transform: scale(1) } }
.iso-paid { animation: iso-paid 2.6s ease-out both; transform-box: fill-box; transform-origin: center; }
@keyframes iso-paid { 0% { transform: translate(0,10px) scale(.5); opacity: 0 } 15% { transform: translate(0,0) scale(1.1); opacity: 1 }
  70% { transform: translate(0,-6px); opacity: 1 } 100% { transform: translate(0,-26px); opacity: 0 } }
@media (prefers-reduced-motion: reduce) { .iso-hall * { animation: none !important; } }
`;
