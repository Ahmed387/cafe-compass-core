import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement } from "react";

import { CAST } from "@/components/floor/FloorGuest";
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

// ---- people

const HAIR_FRONT = [
  // long with side bangs
  "M-12 -2 Q-13 -15 0 -15 Q13 -15 12 -2 Q8 -9 2 -8 Q-3 -12 -7 -7 Q-10 -6 -12 -2 Z",
  // short spiky
  "M-12 -1 L-11 -11 L-7 -9 L-5 -15 L-1 -10 L2 -16 L4 -10 L8 -14 L9 -8 L12 -10 L12 -1 Q4 -7 -12 -1 Z",
  // neat bob with a straight fringe
  "M-12 0 Q-13 -15 0 -15 Q13 -15 12 0 L11 -5 Q0 -9 -11 -5 Z",
];
const HAIR_BACK = [
  "M-13 -4 Q-15 12 -10 18 L10 18 Q15 12 13 -4 Z", // long
  "M-12 -2 Q-12 6 -9 8 L9 8 Q12 6 12 -2 Z", // short
  "M-13 -3 Q-13 9 -9 11 L9 11 Q13 9 13 -3 Z", // bob
];

/** An original anime guest, seated, facing us (or seen from behind on the near chairs). */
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
  const c = CAST[cast % CAST.length]!;
  return (
    <g className={`iso-person habit-${habit}`}>
      <ellipse cx="0" cy="1" rx="11" ry="3.5" fill="rgba(0,0,0,.25)" />
      {/* body */}
      <path d="M-11 0 Q-12 -19 0 -22 Q12 -19 11 0 Z" fill={c.shirt} />
      <path d="M2 -21.5 Q12 -19 11 0 L4 0 Z" fill="rgba(0,0,0,.18)" />
      {!back && <path d="M-3.5 -21.5 L0 -16 L3.5 -21.5 Z" fill="#fff" opacity=".9" />}
      {/* arm with a cup for the sippers */}
      {cup && !back && (
        <g className="iso-arm">
          <path
            d="M8 -16 Q12 -10 6 -9"
            stroke={c.shirt}
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
          />
          <rect x="1.5" y="-13" width="6" height="6" rx="1.5" fill="#fff" />
          <rect x="2.3" y="-12.6" width="4.4" height="1.6" rx=".8" fill="#6b3f20" />
        </g>
      )}
      {/* head */}
      <g className="iso-head">
        <path d={HAIR_BACK[c.style]} transform="translate(0 -36)" fill={c.hair} />
        <rect x="-3" y="-25" width="6" height="5" rx="2" fill={c.skin} />
        {back ? (
          <>
            <circle cx="0" cy="-35" r="12.5" fill={c.hair} />
            <path
              d="M-8 -43 Q-2 -47 6 -44"
              stroke="#fff"
              strokeOpacity=".3"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <circle cx="0" cy="-35" r="12" fill={c.skin} />
            <path
              d="M3 -46 Q13 -40 10 -27 Q6 -24 1 -23.5 Q9 -31 3 -46 Z"
              fill="rgba(120,60,40,.12)"
            />
            {/* eyes: dark iris, a lighter low half, two catch-lights */}
            <g className="iso-eyes">
              <ellipse cx="-4.6" cy="-33" rx="2.6" ry="3.5" fill="#2a1d1a" />
              <ellipse cx="4.6" cy="-33" rx="2.6" ry="3.5" fill="#2a1d1a" />
              <ellipse cx="-4.6" cy="-31.6" rx="1.8" ry="1.6" fill={c.shirt} opacity=".75" />
              <ellipse cx="4.6" cy="-31.6" rx="1.8" ry="1.6" fill={c.shirt} opacity=".75" />
              <circle cx="-3.6" cy="-34.4" r="1.1" fill="#fff" />
              <circle cx="5.6" cy="-34.4" r="1.1" fill="#fff" />
              <circle cx="-5.3" cy="-31.8" r=".5" fill="#fff" />
              <circle cx="3.9" cy="-31.8" r=".5" fill="#fff" />
            </g>
            <ellipse cx="-8" cy="-29.5" rx="2.2" ry="1.1" fill="#ff8c8c" opacity=".45" />
            <ellipse cx="8" cy="-29.5" rx="2.2" ry="1.1" fill="#ff8c8c" opacity=".45" />
            <path
              className="iso-mouth"
              d="M-2 -27.5 Q0 -25.6 2 -27.5"
              stroke="#8a3b2e"
              strokeWidth="1.1"
              fill="none"
              strokeLinecap="round"
            />
            <path d={HAIR_FRONT[c.style]} transform="translate(0 -36)" fill={c.hair} />
            <path
              d="M-7 -46 Q-1 -49.5 6 -46.5"
              stroke="#fff"
              strokeOpacity=".35"
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
            />
          </>
        )}
      </g>
    </g>
  );
}

/** The 20s waiter, standing: white shirt, brown apron, bow tie; with a tray or a notepad. */
function Waiter({ tray = false, pad = false }: { tray?: boolean; pad?: boolean }) {
  return (
    <g className="iso-waiter">
      <ellipse cx="0" cy="1" rx="10" ry="3.5" fill="rgba(0,0,0,.28)" />
      <rect className="iso-leg-a" x="-6" y="-16" width="5" height="16" rx="2.5" fill="#2b2b2b" />
      <rect className="iso-leg-b" x="1" y="-16" width="5" height="16" rx="2.5" fill="#2b2b2b" />
      <path d="M-11 -14 Q-12 -38 0 -40 Q12 -38 11 -14 Z" fill="#fafafa" />
      <path d="M-8 -28 L8 -28 L9.5 -12 L-9.5 -12 Z" fill="#6b3f20" />
      <path d="M-3.5 -39 L0 -37.5 L3.5 -39 L3.5 -35.5 L0 -37.5 L-3.5 -35.5 Z" fill="#c0392b" />
      {tray && (
        <g className="iso-tray">
          <path
            d="M8 -33 Q15 -38 14 -46"
            stroke="#f1c9a5"
            strokeWidth="4"
            fill="none"
            strokeLinecap="round"
          />
          <ellipse cx="15" cy="-47" rx="12" ry="3.2" fill="#d7d7d7" />
          <rect x="7" y="-54" width="6" height="6" rx="1.5" fill="#fff" />
          <rect x="16" y="-55" width="6" height="7" rx="1.5" fill="#fff" />
          <rect x="7.6" y="-53.6" width="4.8" height="1.5" rx=".7" fill="#6b3f20" />
          <rect x="16.6" y="-54.6" width="4.8" height="1.5" rx=".7" fill="#6b3f20" />
        </g>
      )}
      {pad && (
        <g className="iso-pad">
          <rect x="4" y="-33" width="10" height="13" rx="1.5" fill="#fffbe8" stroke="#c9b98a" />
          <path d="M6 -29 h6 M6 -26 h6 M6 -23 h4" stroke="#9a8a60" strokeWidth=".9" />
          <path
            className="iso-pencil"
            d="M15 -35 L10 -24"
            stroke="#e0a030"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      )}
      <rect x="-3" y="-45" width="6" height="6" rx="2" fill="#f1c9a5" />
      <circle cx="0" cy="-54" r="11.5" fill="#f1c9a5" />
      <ellipse cx="-4.3" cy="-52.5" rx="2.4" ry="3.2" fill="#2a1d1a" />
      <ellipse cx="4.3" cy="-52.5" rx="2.4" ry="3.2" fill="#2a1d1a" />
      <circle cx="-3.4" cy="-53.8" r="1" fill="#fff" />
      <circle cx="5.2" cy="-53.8" r="1" fill="#fff" />
      <path
        d="M-2 -47.5 Q0 -45.8 2 -47.5"
        stroke="#8a3b2e"
        strokeWidth="1.1"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M-11.5 -54 Q-12 -67 0 -67 Q12 -67 11.5 -54 Q7 -61 0 -59.5 Q-7 -61 -11.5 -54 Z"
        fill="#1f1a17"
      />
      <path
        d="M-6 -64 Q0 -67 5 -64.5"
        stroke="#fff"
        strokeOpacity=".3"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
    </g>
  );
}

// ---- chairs and tables

const CHAIR = ["#c0392b", "#16806f", "#d68a1c", "#3d5bb5"];

function Chair({ at, color, facing }: { at: Pt; color: string; facing: "front" | "back" }) {
  // A café chair: seat, legs, and a back on the far side of whoever sits on it.
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <ellipse cx="0" cy="2" rx="13" ry="5" fill="rgba(0,0,0,.25)" />
      <path d="M-9 0 V-10 M9 0 V-10 M-4 3 V-8 M4 3 V-8" stroke="#3a2212" strokeWidth="2" />
      {facing === "front" && <rect x="-11" y="-34" width="22" height="22" rx="7" fill={color} />}
      <ellipse cx="0" cy="-11" rx="12" ry="5.5" fill={color} />
      <ellipse cx="0" cy="-12" rx="12" ry="5" fill="rgba(255,255,255,.18)" />
      {facing === "back" && (
        <rect x="-11" y="-30" width="22" height="18" rx="7" fill={color} opacity=".95" />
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

  // floor planks, warm and slightly uneven
  const planks: ReactElement[] = [];
  for (let y = 0; y < Math.ceil(D); y++) {
    for (let x = 0; x < Math.ceil(W); x += 2) {
      const shade = ((x * 7 + y * 13) % 5) - 2;
      const col = `hsl(28 ${46 + shade * 2}% ${52 + shade * 2.2}%)`;
      const x2 = Math.min(x + 2, W);
      const y2 = Math.min(y + 1, D);
      planks.push(
        <polygon
          key={`${x}-${y}`}
          points={pts(iso(x, y), iso(x2, y), iso(x2, y2), iso(x, y2))}
          fill={col}
          stroke="rgba(70,35,15,.35)"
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
            <feDropShadow dx="0" dy="2" stdDeviation="2" floodOpacity=".35" />
          </filter>
          <radialGradient id="iso-pool">
            <stop offset="0" stopColor="#ffd99a" stopOpacity=".55" />
            <stop offset="1" stopColor="#ffd99a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="iso-rug">
            <stop offset="0" stopColor="#8e2f25" stopOpacity=".55" />
            <stop offset=".7" stopColor="#8e2f25" stopOpacity=".35" />
            <stop offset="1" stopColor="#8e2f25" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="iso-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7cc3f0" />
            <stop offset="1" stopColor="#d9f0ff" />
          </linearGradient>
          <linearGradient id="iso-wood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e2aa6d" />
            <stop offset="1" stopColor="#a8683a" />
          </linearGradient>
          <radialGradient id="iso-vignette" cx="50%" cy="45%" r="70%">
            <stop offset=".6" stopColor="#000" stopOpacity="0" />
            <stop offset="1" stopColor="#1a0c04" stopOpacity=".5" />
          </radialGradient>
        </defs>

        {/* walls */}
        <polygon
          points={pts(
            iso(0, 0),
            iso(W, 0),
            { x: iso(W, 0).x, y: iso(W, 0).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="#f3e4cc"
        />
        <polygon
          points={pts(
            iso(0, 0),
            iso(0, D),
            { x: iso(0, D).x, y: iso(0, D).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="#e6d2b2"
        />
        {/* wood panelling, windows with passing clouds, the menu board, shelves and the 20s sign */}
        <polygon points={wq("back", 0, 0, W, 58)} fill="#6b3f20" />
        <polygon points={wq("back", 0, 56, W, 5)} fill="#c99863" />
        {Array.from({ length: Math.floor(W / 1.4) }, (_, k) => (
          <polygon key={`bp${k}`} points={wq("back", 0.3 + k * 1.4, 10, 1, 38)} fill="#7a4a27" />
        ))}
        <polygon points={wq("side", 0, 0, D, 58)} fill="#5c3519" />
        <polygon points={wq("side", 0, 56, D, 5)} fill="#c99863" />
        {Array.from({ length: Math.floor(D / 1.4) }, (_, k) => (
          <polygon key={`sp${k}`} points={wq("side", 0.3 + k * 1.4, 10, 1, 38)} fill="#6b3f20" />
        ))}
        {windows.map((u, k) => (
          <g key={`w${k}`}>
            <polygon points={wq("side", u - 0.15, 72, 2.9, 78)} fill="#5c3519" />
            <polygon points={wq("side", u, 78, 2.6, 66)} fill="url(#iso-sky)" />
            <g className="iso-cloud" style={{ animationDelay: `${k * -5}s` }}>
              <polygon points={wq("side", u + 0.3, 118, 1, 10)} fill="#fff" opacity=".9" />
              <polygon points={wq("side", u + 0.5, 124, 0.6, 8)} fill="#fff" opacity=".9" />
            </g>
            <polygon points={wq("side", u + 1.25, 78, 0.1, 66)} fill="#5c3519" />
            <polygon points={wq("side", u, 110, 2.6, 3)} fill="#5c3519" />
            <polygon points={wq("side", u - 0.3, 66, 3.2, 7)} fill="#c99863" />
            <polygon points={wq("side", u + 0.2, 73, 0.7, 14)} fill="#3f8a3a" />
            <polygon points={wq("side", u + 1.7, 73, 0.6, 10)} fill="#d68a1c" />
          </g>
        ))}
        <polygon points={wq("back", W * 0.06, 74, 2.4, 70)} fill="#6b3f20" />
        <polygon points={wq("back", W * 0.06 + 0.15, 78, 2.1, 62)} fill="#2d2a26" />
        {[0, 1, 2, 3, 4].map((k) => (
          <polygon
            key={`mb${k}`}
            points={wq("back", W * 0.06 + 0.4, 126 - k * 10, 1.6 - (k % 2) * 0.4, 3)}
            fill="#f3e4cc"
            opacity=".65"
          />
        ))}
        <polygon points={wq("back", W * 0.78, 84, 2.2, 52)} fill="#c99863" />
        <polygon points={wq("back", W * 0.78 + 0.15, 89, 1.9, 42)} fill="url(#iso-wood)" />
        <polygon points={wq("back", W * 0.78 + 0.6, 100, 0.9, 20)} fill="#c0392b" opacity=".8" />
        <polygon points={wq("back", W * 0.3, 84, W * 0.4, 4)} fill="#4a2a14" />
        {Array.from({ length: Math.floor((W * 0.4) / 0.5) }, (_, k) => (
          <polygon
            key={`jar${k}`}
            points={wq("back", W * 0.3 + 0.15 + k * 0.5, 88, 0.32, 10 + (k % 3) * 3)}
            fill={["#d68a1c", "#f3e4cc", "#16806f", "#c0392b"][k % 4]}
          />
        ))}
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontWeight="900"
          fontSize="40"
          fill="#6b3f20"
          transform={`translate(${signAt.x} ${signAt.y}) skewY(${(Math.atan2(TH, TW) * 180) / Math.PI})`}
        >
          20s
        </text>
        <text
          x="0"
          y="16"
          textAnchor="middle"
          fontFamily="system-ui, sans-serif"
          fontWeight="700"
          fontSize="10"
          letterSpacing="3"
          fill="#a8683a"
          transform={`translate(${signAt.x} ${signAt.y}) skewY(${(Math.atan2(TH, TW) * 180) / Math.PI})`}
        >
          SPECIALTY COFFEE
        </text>
        {/* the entrance, on the side wall near the front */}
        <polygon points={wq("side", 0.5, 0, 2, 96)} fill="#4a2a14" />
        <polygon points={wq("side", 0.65, 0, 1.7, 88)} fill="#16806f" />
        <polygon points={wq("side", 0.8, 40, 1.4, 40)} fill="url(#iso-sky)" opacity=".8" />

        {/* floor */}
        <g>{planks}</g>
        <polygon
          points={pts(iso(0, 0), iso(W, 0), iso(W, D), iso(0, D))}
          fill="url(#iso-vignette)"
        />

        {/* the bar: back shelf, barista, counter with the machine and cakes */}
        <IsoBox
          iso={iso}
          x={W * 0.3}
          y={0.15}
          w={W * 0.4}
          d={0.7}
          h={70}
          top="#8a5530"
          left="#5c3519"
          right="#6b3f20"
        />
        <g
          transform={`translate(${iso(W * 0.5, 1.6).x} ${iso(W * 0.5, 1.6).y})`}
          className="iso-barista"
        >
          <Person cast={5} />
        </g>
        <IsoBox
          iso={iso}
          x={W * 0.28}
          y={2}
          w={W * 0.44}
          d={1}
          h={44}
          top="#e9c48d"
          left="#5c3519"
          right="#7a4a27"
        />
        <IsoBox
          iso={iso}
          x={W * 0.33}
          y={2.15}
          w={1.1}
          d={0.7}
          h={22}
          z={44}
          top="#d9d9d9"
          left="#8d8d8d"
          right="#b5b5b5"
        />
        <g
          transform={`translate(${iso(W * 0.33 + 0.55, 2.5).x} ${iso(W * 0.33 + 0.55, 2.5).y - 70})`}
        >
          <rect className="iso-steam" x="-3" y="-6" width="4" height="14" rx="2" fill="#fff" />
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
          <circle className="iso-machine-light" cx="10" cy="14" r="2.4" />
        </g>
        <IsoBox
          iso={iso}
          x={W * 0.58}
          y={2.1}
          w={1.4}
          d={0.8}
          h={18}
          z={44}
          top="rgba(220,240,255,.55)"
          left="rgba(200,225,245,.45)"
          right="rgba(210,235,250,.5)"
        />
        {[0, 1, 2].map((k) => {
          const p = iso(W * 0.58 + 0.3 + k * 0.4, 2.5);
          return (
            <ellipse
              key={k}
              cx={p.x}
              cy={p.y - 50}
              rx="5"
              ry="3.5"
              fill={["#f2a7bd", "#7a4a27", "#f4e3a1"][k]}
            />
          );
        })}

        {/* pendant lights and their pools of light */}
        {Array.from({ length: cols }, (_, k) => {
          const f = iso(1.2 + k * CELL + CELL / 2, BAR_DEPTH + 0.6 + CELL / 2);
          return (
            <g key={k}>
              <ellipse
                cx={f.x}
                cy={f.y}
                rx="120"
                ry="60"
                fill="url(#iso-pool)"
                className="iso-pool"
                style={{ animationDelay: `${k * -1.2}s` }}
              />
            </g>
          );
        })}

        {/* plants and the entrance */}
        <Plant at={iso(0.7, D - 0.8)} />
        <Plant at={iso(W - 0.6, 0.6)} tall />
        <Plant at={iso(0.6, BAR_DEPTH - 0.4)} tall />
        <g transform={`translate(${door.x} ${door.y})`}>
          <ellipse cx="0" cy="0" rx="30" ry="13" fill="#16806f" opacity=".55" />
          <Pill x={0} y={-112} text={ar ? "المدخل" : "Entrance"} bg="#16806f" ar={ar} />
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
              <ellipse cx="0" cy="4" rx="96" ry="48" fill="url(#iso-rug)" />
              <ellipse className="iso-hit" cx="0" cy="-10" rx="92" ry="62" fill="transparent" />
              {/* far chairs and the guests on them */}
              {seatsW
                .filter((s) => s.far)
                .map((s, k) => (
                  <g key={`fc${k}`}>
                    <Chair
                      at={{ x: s.p.x - c.x, y: s.p.y - c.y }}
                      color={CHAIR[(i + k) % 4]!}
                      facing="front"
                    />
                    {renderGuest(k, true, s.p)}
                  </g>
                ))}
              {/* the table */}
              <ellipse cx="0" cy="6" rx="34" ry="13" fill="rgba(0,0,0,.28)" />
              <rect x="-4" y="-22" width="8" height="26" fill="#4a2a14" />
              <ellipse cx="0" cy="3" rx="16" ry="6" fill="#3a2010" />
              <ellipse cx="0" cy="-20" rx="44" ry="21" fill="#7a4523" />
              <ellipse cx="0" cy="-24" rx="44" ry="21" fill="url(#iso-wood)" />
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
                      color={CHAIR[(i + k + 2) % 4]!}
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
                <text
                  x="0"
                  y="40"
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="#fff3dd"
                  opacity=".85"
                  fontFamily="system-ui, sans-serif"
                >
                  {ar ? "فاضية · اضغط للجلوس" : "free · tap to seat"}
                </text>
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
  const h = tall ? 46 : 30;
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <ellipse cx="0" cy="2" rx="14" ry="5" fill="rgba(0,0,0,.25)" />
      <path d="M-11 0 L-9 -18 L9 -18 L11 0 Z" fill="#c4732d" />
      <rect x="-10" y="-20" width="20" height="4" rx="1" fill="#a65a1d" />
      <g className="iso-leaves">
        <ellipse cx="0" cy={-20 - h * 0.6} rx="13" ry={h * 0.5} fill="#3f8a3a" />
        <ellipse cx="-9" cy={-22 - h * 0.35} rx="9" ry={h * 0.35} fill="#5aa955" />
        <ellipse cx="9" cy={-22 - h * 0.4} rx="9" ry={h * 0.35} fill="#4c9a46" />
        <ellipse cx="-3" cy={-22 - h * 0.8} rx="6" ry="4" fill="#7cc46f" opacity=".8" />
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
  background: radial-gradient(ellipse at 50% 0%, #3b2414, #1c1009 75%); box-shadow: 0 24px 48px -24px rgba(0,0,0,.7); }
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
