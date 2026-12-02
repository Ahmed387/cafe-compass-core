import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement } from "react";

import type { TableStage } from "@/lib/floor";

/**
 * The café as a living isometric scene in a warm, hand-painted anime look: tall sunlit windows full
 * of greenery, dark walnut panelling with the gold 20s sign, a long wooden bar with brass lamps and
 * a pastry case, honey-coloured plank floor in golden afternoon light, and every table in place
 * with its chairs. Original anime guests sit, chat, laugh and sip; a waiter does rounds.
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

// ---- people (warm hand-painted anime: natural proportions, fine dark-brown lines)

const INK = "#3a2417"; // the outline colour for everything drawn in the scene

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
  // auburn hair, cream knit
  {
    hair: "#a8482a",
    shine: "#e08a5c",
    eye: "#6a3a1e",
    skin: "#f6d6bd",
    top: "#efe3cc",
    trim: "#c9b48e",
    style: 0,
  },
  // black hair, charcoal shirt
  {
    hair: "#1d1716",
    shine: "#5a4a44",
    eye: "#3a2a22",
    skin: "#efc9ab",
    top: "#2f3137",
    trim: "#5a5e66",
    style: 1,
  },
  // chestnut hair, olive jacket
  {
    hair: "#5e3a22",
    shine: "#9a6a44",
    eye: "#4a2e1a",
    skin: "#f2cfb2",
    top: "#6b7445",
    trim: "#e9dfc6",
    style: 1,
  },
  // dark brown bob, navy cardigan, hair clip
  {
    hair: "#3b261b",
    shine: "#7a5a46",
    eye: "#3b261b",
    skin: "#f4d3b9",
    top: "#2e3c5a",
    trim: "#efe6d2",
    style: 2,
    acc: "clip",
  },
  // honey blonde, mustard sweater
  {
    hair: "#c79a52",
    shine: "#efcf8c",
    eye: "#5a4a2a",
    skin: "#f7dcc4",
    top: "#c08a2e",
    trim: "#f2e6cc",
    style: 3,
  },
  // black long hair, white blouse
  {
    hair: "#231b1a",
    shine: "#5d504c",
    eye: "#3a2a2a",
    skin: "#f1cdb0",
    top: "#f4efe6",
    trim: "#b8a88a",
    style: 0,
  },
  // brown hair with glasses, burgundy shirt
  {
    hair: "#4a2e20",
    shine: "#86604a",
    eye: "#3a2418",
    skin: "#dcae8a",
    top: "#7a3030",
    trim: "#e7d9bf",
    style: 2,
    acc: "glasses",
  },
  // soft brown hair, sage hoodie
  {
    hair: "#6d4630",
    shine: "#a8785a",
    eye: "#4a2e1e",
    skin: "#f3d0b4",
    top: "#7d8f6a",
    trim: "#efe6d2",
    style: 1,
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
          <ellipse cx="0" cy=".6" rx="3" ry="3.8" fill="#2a1a14" />
          <ellipse cx="0" cy="1.8" rx="2.2" ry="1.9" fill={look.eye} />
          <circle cx="1.1" cy="-1" r="1.2" fill="#fff" />
          <path
            d="M-4.6 -2.8 Q0 -5.6 4.6 -2.8"
            stroke="#2a1a14"
            strokeWidth="1.6"
            fill="none"
            strokeLinecap="round"
          />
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
      <ellipse cx="0" cy="1" rx="15" ry="5" fill="rgba(40,22,10,.3)" />
      {/* shoulders and torso */}
      <path
        d="M-14 0 L-15.5 -25 Q-15 -33 -6 -35 L6 -35 Q15 -33 15.5 -25 L14 0 Z"
        fill={c.top}
        stroke={INK}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path d="M5 -34 Q15 -31 15 -22 L14 -1 L6 -1 Q9 -18 5 -34 Z" fill="rgba(40,20,8,.22)" />
      <path
        d="M-14.6 -4 L-15.6 -25 Q-15 -32 -8 -34.4"
        stroke="#ffd58a"
        strokeWidth="1.6"
        fill="none"
        opacity=".55"
      />
      {!back && (
        <>
          <path
            d="M-5 -35 Q0 -29 5 -35 Q0 -32 -5 -35 Z"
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
      {/* head, smaller than a chibi's: natural anime proportions */}
      <g transform="translate(0 -35) scale(.66) translate(0 29)">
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
              <ellipse cx="-10.5" cy="-37.5" rx="3.4" ry="1.6" fill="#f08a7a" opacity=".3" />
              <ellipse cx="10.5" cy="-37.5" rx="3.4" ry="1.6" fill="#f08a7a" opacity=".3" />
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
        y="-23"
        width="5.5"
        height="23"
        rx="2.7"
        fill="#2b2b33"
        stroke={INK}
        strokeWidth="1"
      />
      <rect
        className="iso-leg-b"
        x="1"
        y="-23"
        width="5.5"
        height="23"
        rx="2.7"
        fill="#2b2b33"
        stroke={INK}
        strokeWidth="1"
      />
      <g transform="translate(0 -8)">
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
            <ellipse
              cx="16"
              cy="-47"
              rx="13"
              ry="3.6"
              fill="#cfd3d6"
              stroke={INK}
              strokeWidth="1"
            />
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
        <g transform="translate(0 -40) scale(.74) translate(0 30)">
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
          <ellipse cx="-10" cy="-38.5" rx="3" ry="1.6" fill="#f08a7a" opacity=".28" />
          <ellipse cx="10" cy="-38.5" rx="3" ry="1.6" fill="#f08a7a" opacity=".28" />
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
    </g>
  );
}

// ---- chairs and tables

const CUSHION = ["#6b3a22", "#5e3320", "#74412a", "#6b3a22"];

function Chair({ at, color, facing }: { at: Pt; color: string; facing: "front" | "back" }) {
  // A dark walnut café chair with a leather seat; its back is on the far side of whoever sits on it.
  const wood = "#5a3520";
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <ellipse cx="0" cy="2" rx="14" ry="5" fill="rgba(90,59,43,.2)" />
      <path
        d="M-10 1 V-11 M10 1 V-11 M-5 4 V-9 M5 4 V-9"
        stroke="#3e2414"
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
          <rect x="-8" y="-34" width="16" height="5" rx="2" fill="#7a4a2c" />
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
          <rect x="-8" y="-28" width="16" height="4" rx="2" fill="#7a4a2c" />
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

  // floor: honey-coloured planks, long boards with staggered joints
  const planks: ReactElement[] = [];
  const BOARD = 0.5; // board width (floor units); boards run along the bar wall
  for (let r = 0; r < Math.ceil(D / BOARD); r++) {
    const y = r * BOARD;
    const y2 = Math.min(y + BOARD, D);
    for (let x = -((r * 1.3) % 3); x < W; x += 3) {
      const x1 = Math.max(0, x);
      const x2 = Math.min(x + 3, W);
      planks.push(
        <polygon
          key={`${r}-${x1.toFixed(2)}`}
          points={pts(iso(x1, y), iso(x2, y), iso(x2, y2), iso(x1, y2))}
          fill={
            ["#a8682f", "#b5733a", "#9e612c", "#b06e36", "#a46530"][
              (r * 7 + Math.round(x1 * 3)) % 5
            ]
          }
          stroke="#6e3c1a"
          strokeWidth=".5"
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
            <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#1a0d05" floodOpacity=".45" />
          </filter>
          <radialGradient id="iso-pool">
            <stop offset="0" stopColor="#ffd98a" stopOpacity=".55" />
            <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="iso-outside" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff4cf" />
            <stop offset=".35" stopColor="#f3dc8e" />
            <stop offset=".7" stopColor="#b9b85e" />
            <stop offset="1" stopColor="#6f7a34" />
          </linearGradient>
          <linearGradient id="iso-beam" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffe29a" stopOpacity=".75" />
            <stop offset="1" stopColor="#ffe6a3" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="iso-wood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#7a4a2a" />
            <stop offset=".5" stopColor="#5a3420" />
            <stop offset="1" stopColor="#43261a" />
          </linearGradient>
          <linearGradient id="iso-panel" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a2416" />
            <stop offset="1" stopColor="#5a3822" />
          </linearGradient>
          <radialGradient id="iso-sun" cx=".1" cy=".55" r=".9">
            <stop offset="0" stopColor="#ffcf6a" stopOpacity=".38" />
            <stop offset=".55" stopColor="#ff9a3a" stopOpacity=".1" />
            <stop offset="1" stopColor="#2a1408" stopOpacity=".32" />
          </radialGradient>
          <radialGradient id="iso-glow">
            <stop offset="0" stopColor="#ffd77a" stopOpacity=".95" />
            <stop offset="1" stopColor="#ffb648" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* walls: dark walnut panelling on the bar wall, floor-to-ceiling windows on the side */}
        <polygon
          points={pts(
            iso(0, 0),
            iso(W, 0),
            { x: iso(W, 0).x, y: iso(W, 0).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="url(#iso-panel)"
        />
        <polygon
          points={pts(
            iso(0, 0),
            iso(0, D),
            { x: iso(0, D).x, y: iso(0, D).y - WALL },
            { x: iso(0, 0).x, y: iso(0, 0).y - WALL },
          )}
          fill="#2e1d12"
        />
        <polygon points={wq("back", 0, WALL - 10, W, 10)} fill="#24160d" />
        <polygon points={wq("side", 0, WALL - 10, D, 10)} fill="#1e120a" />
        <polygon points={wq("back", 0, 0, W, 52)} fill="#4a2e1c" />
        <polygon points={wq("back", 0, 50, W, 4)} fill="#b8913f" />
        {Array.from({ length: Math.floor(W / 1.1) }, (_, k) => (
          <polygon
            key={`wb${k}`}
            points={wq("back", 0.25 + k * 1.1, 6, 0.85, 38)}
            fill="#5a3824"
            stroke="#2e1b10"
            strokeWidth=".8"
          />
        ))}
        {Array.from({ length: Math.floor(W / 1.6) }, (_, k) => (
          <polygon
            key={`wp${k}`}
            points={wq("back", 0.3 + k * 1.6, 58, 0.05, WALL - 70)}
            fill="#22140b"
          />
        ))}
        <polygon points={wq("side", 0, 0, D, 22)} fill="#3a2416" />
        <polygon points={wq("side", 0, 20, D, 4)} fill="#b8913f" />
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
            <polygon points={wq("side", u - 0.15, 24, 3.6, 118)} fill="#1f1610" />
            <polygon points={wq("side", u, 27, 3.3, 112)} fill="url(#iso-outside)" />
            <g className="iso-cloud" style={{ animationDelay: `${k * -5}s` }}>
              <polygon points={wq("side", u + 0.3, 104, 1.4, 14)} fill="#fff8dc" opacity=".7" />
            </g>
            <polygon points={wq("side", u + 0.1, 27, 1.3, 46)} fill="#5f7a2e" opacity=".85" />
            <polygon points={wq("side", u + 0.5, 50, 0.9, 30)} fill="#7f9a3c" opacity=".8" />
            <polygon points={wq("side", u + 1.8, 27, 1.4, 58)} fill="#556f28" opacity=".85" />
            <polygon points={wq("side", u + 2.1, 64, 1, 26)} fill="#8faa46" opacity=".75" />
            {[0.82, 1.65, 2.48].map((m) => (
              <polygon key={m} points={wq("side", u + m, 27, 0.07, 112)} fill="#1f1610" />
            ))}
            {[60, 96].map((v) => (
              <polygon key={v} points={wq("side", u, v, 3.3, 2)} fill="#1f1610" />
            ))}
            <polygon points={wq("side", u - 0.3, 22, 3.9, 5)} fill="#4a2e1c" />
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
                    fill={j % 2 ? "#3f6a2a" : "#5c8a36"}
                    stroke={INK}
                    strokeWidth=".8"
                  />
                ))}
              </g>
            </g>
          );
        })}
        {/* the bar wall: chalk menu, shelves of cups, the 20s plaque, framed prints */}
        <polygon points={wq("back", W * 0.04, 62, 2.4, 70)} fill="#b8913f" />
        <polygon points={wq("back", W * 0.04 + 0.15, 66, 2.1, 62)} fill="#1f2421" />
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
            <polygon points={wq("back", W * 0.28, 70 + r * 30, W * 0.44, 4)} fill="#7a4a2a" />
            {Array.from({ length: Math.floor((W * 0.44) / 0.55) }, (_, k) => (
              <polygon
                key={k}
                points={wq("back", W * 0.28 + 0.2 + k * 0.55, 74 + r * 30, 0.32, 9 - ((k + r) % 3))}
                fill={
                  (k + r) % 4 === 0
                    ? "#c98a2e"
                    : (k + r) % 4 === 1
                      ? "#efe3cc"
                      : (k + r) % 4 === 2
                        ? "#8a4a1e"
                        : "#e0b45a"
                }
              />
            ))}
          </g>
        ))}
        <polygon points={wq("back", W * 0.8, 92, 2.4, 34)} fill="#c9a24a" />
        <polygon points={wq("back", W * 0.8 + 0.12, 95, 2.16, 28)} fill="#2a1a10" />
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontWeight="900"
          fontSize="22"
          fill="#e8c46a"
          transform={`translate(${iso(W * 0.8 + 1.2, 0).x} ${iso(W * 0.8 + 1.2, 0).y - 100}) skewY(${(Math.atan2(TH, TW) * 180) / Math.PI})`}
        >
          20s
        </text>
        <polygon points={wq("back", W * 0.8 + 0.3, 56, 0.9, 26)} fill="#b8913f" />
        <polygon points={wq("back", W * 0.8 + 0.38, 59, 0.74, 20)} fill="#d9a96a" />
        <polygon points={wq("back", W * 0.8 + 1.4, 60, 0.8, 22)} fill="#b8913f" />
        <polygon points={wq("back", W * 0.8 + 1.48, 63, 0.64, 16)} fill="#8a5a3a" />
        {/* the entrance, on the window wall near the front */}
        <polygon points={wq("side", 0.5, 0, 2, 100)} fill="#b8913f" />
        <polygon points={wq("side", 0.65, 0, 1.7, 92)} fill="#3a2416" />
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
          top="#6b4428"
          left="#3e2416"
          right="#4e2f1c"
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
          top="#4a2a18"
          left="#5a3520"
          right="#6e4227"
        />
        {Array.from({ length: Math.floor((W * 0.52) / 0.7) }, (_, k) => {
          const a = iso(W * 0.24 + 0.35 + k * 0.7, 3.1);
          return (
            <path key={`bp${k}`} d={`M${a.x} ${a.y - 4} v-34`} stroke="#3a2214" strokeWidth="1.4" />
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
          top="#cfccc4"
          left="#6e6a64"
          right="#9a968e"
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
          top="rgba(255,236,190,.45)"
          left="rgba(255,214,140,.35)"
          right="rgba(255,226,165,.4)"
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
                fill={["#d98a3a", "#7a4a2a", "#e8a94e", "#c9782e"][k]}
                stroke={INK}
                strokeWidth=".7"
              />
              <rect
                x="-6"
                y="-3"
                width="12"
                height="5"
                fill={["#d98a3a", "#7a4a2a", "#e8a94e", "#c9782e"][k]}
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
                stroke="#b8913f"
                strokeWidth="2.2"
                fill="none"
                strokeLinecap="round"
              />
              <ellipse
                cx="0"
                cy="-23"
                rx="9"
                ry="4"
                fill="#5a3520"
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
              <path d={`M${p.x} ${y - 80} V${y}`} stroke="#1f140c" strokeWidth="1.2" />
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
                fill="#c9962e"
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
              rx="150"
              ry="72"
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
            fill="#6b3a22"
            stroke="#b8913f"
            strokeWidth="1.2"
            opacity=".9"
          />
          <Pill
            x={0}
            y={-112}
            text={ar ? "المدخل" : "Entrance"}
            bg="#3a2416"
            fg="#f3d48a"
            ar={ar}
          />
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
              <ellipse cx="0" cy="4" rx="78" ry="38" fill="rgba(40,18,6,.18)" />
              <ellipse cx="-14" cy="0" rx="60" ry="26" fill="url(#iso-pool)" />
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
                fill="#3a2010"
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
              <ellipse cx="-12" cy="-29" rx="22" ry="7" fill="#ffd58a" opacity=".22" />
              {/* a little vase of white flowers on every table */}
              <g transform="translate(14 -34)">
                <path
                  d="M-3 8 Q-4 2 -2 -2 L2 -2 Q4 2 3 8 Z"
                  fill="rgba(230,240,235,.7)"
                  stroke={INK}
                  strokeWidth=".6"
                />
                <path d="M0 -2 L-3 -9 M0 -2 L1 -11 M0 -2 L4 -8" stroke="#4f6a2a" strokeWidth=".9" />
                {[
                  [-3, -10],
                  [1, -12],
                  [4, -9],
                  [-1, -8],
                ].map(([fx, fy], k) => (
                  <circle
                    key={k}
                    cx={fx}
                    cy={fy}
                    r="2"
                    fill="#fbf6ea"
                    stroke="#d8c9a6"
                    strokeWidth=".4"
                  />
                ))}
              </g>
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
                fill="#f6dfae"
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
                  bg="#2e1c10"
                  fg="#f3d48a"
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

        {/* golden afternoon light from the windows, and a soft vignette */}
        <rect
          x="0"
          y="0"
          width={width}
          height={height}
          fill="url(#iso-sun)"
          pointerEvents="none"
          style={{ mixBlendMode: "soft-light" }}
        />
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
        fill="#3a2a20"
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
        fill="#4e3a2c"
        stroke={INK}
        strokeWidth="1.2"
      />
      <g className="iso-leaves">
        {[
          [-12, -0.45, -30, "#3f6a2a"],
          [12, -0.5, 30, "#4f7a30"],
          [-6, -0.8, -12, "#6a9238"],
          [7, -0.85, 14, "#3f6a2a"],
          [0, -1, 0, "#5c8a36"],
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
  background: radial-gradient(ellipse at 20% 30%, #6a4426, #2a1a0e 85%); box-shadow: 0 20px 40px -24px rgba(40,20,8,.7); }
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
