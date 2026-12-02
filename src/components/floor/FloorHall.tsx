import type { CSSProperties } from "react";

import { CAST, FloorGuest } from "@/components/floor/FloorGuest";

/**
 * The whole café as one living hall: a coffee bar with a barista at the back, hanging lamps, plants,
 * the entrance, and every table in its place. Guests sit and sip and chat, a waiter carries a tray
 * between the tables, new guests walk in from the door and leave through it after paying.
 * Pure CSS and SVG (no 3D library), so it runs smoothly on the cashier's tablet.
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
};

const BAR_H = 150;
const ROW_H = 158;
// Seats around a table: two behind it, one at each end.
const SEATS = [
  { x: 44, y: 6, z: 1 },
  { x: 84, y: 6, z: 1 },
  { x: 4, y: 26, z: 3 },
  { x: 124, y: 26, z: 3 },
];
const SEAT_ORDER = [0, 1, 2, 3];

export function hallLayout(count: number) {
  const cols = count <= 4 ? count || 1 : count <= 9 ? 3 : count <= 16 ? 4 : 5;
  const rows = Math.ceil(count / cols);
  return { cols, rows, height: BAR_H + rows * ROW_H + 70 };
}

export function FloorHall({
  tables,
  canTap,
  onTap,
  ar,
}: {
  tables: HallTable[];
  canTap: boolean;
  onTap: (t: HallTable) => void;
  ar: boolean;
}) {
  const { cols, height } = hallLayout(tables.length);
  return (
    <div className="hall" style={{ height }} dir="ltr">
      <style>{HALL_CSS}</style>
      <HallBackdrop ar={ar} />
      <Waiter />

      {tables.map((t, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const stagger = row % 2 ? 4 : -4;
        const left = 8 + (col + 0.5) * (84 / cols) + (cols > 1 ? stagger : 0);
        const top = BAR_H + row * ROW_H;
        // How far the door is from this table, for walking in and out (door: bottom right).
        const style = {
          left: `${left}%`,
          top,
          "--to-door-x": `${92 - left}cqw`,
          "--to-door-y": `${height - top - 40}px`,
        } as CSSProperties;
        const busy = Boolean(t.id);
        return (
          <button
            key={t.label}
            type="button"
            className={`hall-table ${busy ? "is-busy" : ""}`}
            style={style}
            disabled={!canTap}
            onClick={() => onTap(t)}
            aria-label={
              busy
                ? ar
                  ? `ترابيزة ${t.label}: اضغط للطلب`
                  : `Table ${t.label}: tap to order`
                : ar
                  ? `ترابيزة ${t.label}: اضغط عشان تقعّد زباين`
                  : `Table ${t.label}: tap to seat guests`
            }
          >
            {/* chairs */}
            {SEATS.map((s, k) => (
              <span
                key={`c${k}`}
                className={`hall-chair ${k >= 2 ? "is-side" : ""}`}
                style={{ left: s.x + 4, top: s.y + 16, zIndex: s.z - 1 }}
              />
            ))}

            {/* guests sitting, each with their own little habit */}
            {t.seated.slice(0, 4).map((c, k) => {
              const s = SEATS[SEAT_ORDER[k]!]!;
              return (
                <span
                  key={`${t.id}-${k}`}
                  className={`hall-guest is-in habit-${(c + k) % 4}`}
                  style={{ left: s.x, top: s.y, zIndex: s.z, animationDelay: `${k * 0.35}s` }}
                >
                  <FloorGuest index={c % CAST.length} state="in" delay={0} />
                </span>
              );
            })}
            {t.leaving.slice(0, 4).map((c, k) => {
              const s = SEATS[SEAT_ORDER[k]!]!;
              return (
                <span
                  key={`${t.leavingId}-out-${k}`}
                  className="hall-guest is-out"
                  style={{ left: s.x, top: s.y, zIndex: 6, animationDelay: `${k * 0.25}s` }}
                >
                  <FloorGuest index={c % CAST.length} state="in" delay={0} />
                </span>
              );
            })}

            {/* the table, its cups, and its name */}
            <span className="hall-top">
              {t.seated.slice(0, 4).map((_, k) => (
                <span key={`cup${k}`} className="hall-cup" style={{ left: 22 + k * 20 }}>
                  <span className="hall-steam" style={{ animationDelay: `${k * 0.7}s` }} />
                </span>
              ))}
              <span className="hall-name">{t.label}</span>
            </span>
            <span className="hall-leg" />
            <span className="hall-foot" />

            {busy ? (
              <span className="hall-bubble" dir={ar ? "rtl" : "ltr"}>
                {t.total}
                {t.minutes != null && (
                  <small>
                    {" "}
                    · {t.minutes}
                    {ar ? "د" : "m"}
                  </small>
                )}
              </span>
            ) : (
              <span className="hall-free">{ar ? "فاضية" : "free"}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function HallBackdrop({ ar }: { ar: boolean }) {
  return (
    <div className="hall-backdrop" aria-hidden>
      {/* back wall with windows and the coffee bar */}
      <div className="hall-wall">
        <div className="hall-window" style={{ left: "6%" }}>
          <span className="hall-cloud" />
        </div>
        <div className="hall-window" style={{ left: "22%" }}>
          <span className="hall-cloud" style={{ animationDelay: "-9s" }} />
        </div>
        <div className="hall-sign">20s</div>
        <div className="hall-bar">
          <span className="hall-machine">
            <span className="hall-steam big" />
            <span className="hall-steam big" style={{ animationDelay: "1.1s", left: 26 }} />
          </span>
          <span className="hall-barista">
            <FloorGuest index={5} state="in" />
          </span>
          <span className="hall-shelf" />
        </div>
        <div className="hall-window" style={{ right: "6%" }}>
          <span className="hall-cloud" style={{ animationDelay: "-4s" }} />
        </div>
      </div>
      {[14, 38, 62, 86].map((x, i) => (
        <span
          key={x}
          className="hall-lamp"
          style={{ left: `${x}%`, animationDelay: `${i * -1.3}s` }}
        >
          <span className="hall-glow" />
        </span>
      ))}
      <span className="hall-plant" style={{ left: 8, bottom: 26 }} />
      <span className="hall-plant" style={{ right: 120, top: 128 }} />
      <span className="hall-door">
        <span>{ar ? "المدخل" : "Entrance"}</span>
      </span>
    </div>
  );
}

/** The waiter: walks the aisle in front of the bar with a tray, turns around, and goes back. */
function Waiter() {
  return (
    <span className="hall-waiter" aria-hidden>
      <svg viewBox="0 0 60 92" width="40" height="62">
        {/* tray with cups held up */}
        <rect x="30" y="34" width="26" height="3" rx="1.5" fill="#d9d9d9" />
        <rect x="34" y="27" width="6" height="7" rx="1.5" fill="#fff" />
        <rect x="44" y="27" width="6" height="7" rx="1.5" fill="#fff" />
        <path d="M40 46 L46 37" stroke="#f1c9a5" strokeWidth="4" strokeLinecap="round" />
        {/* legs walking */}
        <rect className="hall-leg-a" x="21" y="70" width="6" height="20" rx="3" fill="#2b2b2b" />
        <rect className="hall-leg-b" x="32" y="70" width="6" height="20" rx="3" fill="#2b2b2b" />
        {/* shirt and apron */}
        <path d="M15 74 Q15 48 30 46 Q45 48 45 74 Z" fill="#fafafa" />
        <path d="M20 58 L40 58 L42 76 L18 76 Z" fill="#3b2416" />
        <rect x="26" y="40" width="8" height="8" rx="3" fill="#f1c9a5" />
        {/* head, hair, big eyes */}
        <ellipse cx="30" cy="25" rx="15" ry="17" fill="#f1c9a5" />
        <path d="M15 22 Q15 7 30 7 Q45 7 45 22 Q38 15 30 17 Q22 15 15 22 Z" fill="#1f1a17" />
        <ellipse cx="24" cy="27" rx="3" ry="4" fill="#1b1b1b" />
        <ellipse cx="36" cy="27" rx="3" ry="4" fill="#1b1b1b" />
        <circle cx="25" cy="25.5" r="1.1" fill="#fff" />
        <circle cx="37" cy="25.5" r="1.1" fill="#fff" />
        <path
          d="M27 34 Q30 36.5 33 34"
          stroke="#7a3b2e"
          strokeWidth="1.3"
          fill="none"
          strokeLinecap="round"
        />
        {/* bow tie */}
        <path d="M26 47 L30 49 L34 47 L34 51 L30 49 L26 51 Z" fill="#a33b20" />
      </svg>
    </span>
  );
}

export const HALL_CSS = `
.hall { position: relative; width: 100%; overflow: hidden; border-radius: 1.5rem; container-type: inline-size;
  border: 1px solid rgba(120,80,40,.5);
  background:
    repeating-linear-gradient(90deg, rgba(0,0,0,.10) 0 1px, transparent 1px 64px),
    repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 2px, transparent 2px 22px),
    linear-gradient(180deg, #8a5a33 0%, #7a4c2a 40%, #6a4024 100%);
  box-shadow: inset 0 0 60px rgba(0,0,0,.45); }
.hall-backdrop { position: absolute; inset: 0; pointer-events: none; }
.hall-wall { position: absolute; inset: 0 0 auto 0; height: 118px;
  background: linear-gradient(180deg, #efe1c8 0%, #e2cfae 100%); border-bottom: 8px solid #5a361d; }
.hall-window { position: absolute; top: 14px; width: 13%; height: 60px; border: 5px solid #5a361d; border-radius: 6px; overflow: hidden;
  background: linear-gradient(180deg, #9fd3f0, #d8eefa); }
.hall-cloud { position: absolute; top: 14px; left: -40px; width: 38px; height: 14px; background: #fff; border-radius: 10px;
  box-shadow: 12px -6px 0 2px #fff; animation: hall-cloud 18s linear infinite; }
@keyframes hall-cloud { to { transform: translateX(240px) } }
.hall-sign { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); font: 900 30px/1 sans-serif; color: #5a361d;
  letter-spacing: .06em; text-shadow: 0 0 12px rgba(255,190,90,.7); animation: hall-neon 4s ease-in-out infinite; }
@keyframes hall-neon { 0%,100% { opacity: 1 } 50% { opacity: .82 } }
.hall-bar { position: absolute; left: 36%; width: 28%; top: 62px; height: 56px; }
.hall-bar::before { content: ""; position: absolute; inset: 22px 0 0 0; background: linear-gradient(180deg,#6b3f20,#4a2a14); border-radius: 6px 6px 0 0;
  box-shadow: 0 -3px 0 #c28a52 inset; z-index: 2; }
.hall-machine { position: absolute; left: 10%; top: 4px; width: 44px; height: 22px; background: linear-gradient(180deg,#c9c9c9,#8d8d8d); border-radius: 4px; z-index: 3; }
.hall-barista { position: absolute; left: 50%; top: -14px; transform: translateX(-50%) scale(.85); z-index: 1; animation: hall-barista 2.6s ease-in-out infinite; }
@keyframes hall-barista { 0%,100% { transform: translateX(-50%) scale(.85) rotate(-3deg) } 50% { transform: translateX(-46%) scale(.85) rotate(3deg) } }
.hall-shelf { position: absolute; right: 8%; top: 2px; width: 36px; height: 20px; z-index: 3;
  background: repeating-linear-gradient(90deg, #6b3f20 0 6px, #e9c48d 6px 10px); border-radius: 2px; }
.hall-steam { position: absolute; left: 12px; top: -10px; width: 4px; height: 12px; border-radius: 4px; background: rgba(255,255,255,.75);
  animation: hall-steam 2.2s ease-out infinite; }
.hall-steam.big { width: 6px; height: 18px; top: -18px; }
@keyframes hall-steam { 0% { transform: translateY(4px) scaleY(.6); opacity: 0 } 30% { opacity: .9 } 100% { transform: translateY(-14px) translateX(3px) scaleY(1.2); opacity: 0 } }
.hall-lamp { position: absolute; top: 0; width: 2px; height: 34px; background: #3a2212; transform-origin: top center; animation: hall-swing 5s ease-in-out infinite; }
.hall-lamp::after { content: ""; position: absolute; left: -12px; top: 32px; width: 26px; height: 14px; border-radius: 14px 14px 4px 4px; background: #2e2e2e; }
.hall-glow { position: absolute; left: -38px; top: 40px; width: 78px; height: 60px; border-radius: 50%;
  background: radial-gradient(ellipse at top, rgba(255,214,140,.55), transparent 70%); }
@keyframes hall-swing { 0%,100% { transform: rotate(-4deg) } 50% { transform: rotate(4deg) } }
.hall-plant { position: absolute; width: 34px; height: 46px; border-radius: 0 0 6px 6px;
  background: radial-gradient(circle at 50% 20%, #4f9a4a 0 14px, transparent 15px), radial-gradient(circle at 25% 35%, #3f8a3a 0 11px, transparent 12px),
    radial-gradient(circle at 75% 35%, #5aa955 0 11px, transparent 12px), linear-gradient(180deg, transparent 60%, #b5651d 60%);
  transform-origin: bottom center; animation: hall-sway 6s ease-in-out infinite; }
@keyframes hall-sway { 0%,100% { transform: rotate(-2deg) } 50% { transform: rotate(2deg) } }
.hall-door { position: absolute; right: 14px; bottom: 0; width: 78px; height: 14px; border-radius: 6px 6px 0 0; background: #3a2212;
  display: flex; justify-content: center; }
.hall-door span { position: absolute; top: -18px; font: 700 11px sans-serif; color: #f5e6cf; background: #5a361d; padding: 1px 8px; border-radius: 6px; }

/* the waiter walks the aisle in front of the bar */
.hall-waiter { position: absolute; top: 96px; left: 4%; z-index: 40; animation: hall-patrol 16s linear infinite; }
.hall-waiter svg { animation: hall-step .45s ease-in-out infinite; }
@keyframes hall-patrol { 0% { left: 4%; transform: scaleX(1) } 48% { left: 88%; transform: scaleX(1) } 50% { left: 88%; transform: scaleX(-1) }
  98% { left: 4%; transform: scaleX(-1) } 100% { left: 4%; transform: scaleX(1) } }
@keyframes hall-step { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
.hall-leg-a { animation: hall-leg .45s ease-in-out infinite; transform-origin: 24px 70px; }
.hall-leg-b { animation: hall-leg .45s ease-in-out infinite reverse; transform-origin: 35px 70px; }
@keyframes hall-leg { 0%,100% { transform: rotate(12deg) } 50% { transform: rotate(-12deg) } }

/* one table with its chairs and guests */
.hall-table { position: absolute; width: 160px; height: 124px; transform: translateX(-50%); border: 0; background: none; padding: 0;
  cursor: pointer; z-index: 10; transition: filter .2s, transform .2s; }
.hall-table:disabled { cursor: default; }
.hall-table:not(:disabled):hover { filter: brightness(1.12) drop-shadow(0 0 10px rgba(255,210,140,.55)); transform: translateX(-50%) translateY(-2px); }
.hall-table:focus-visible { outline: 3px solid #fcd34d; outline-offset: 4px; border-radius: 16px; }
.hall-chair { position: absolute; width: 28px; height: 40px; border-radius: 10px 10px 3px 3px;
  background: linear-gradient(180deg, #5e3519, #3f2210); box-shadow: inset 0 -6px 0 rgba(0,0,0,.25); }
.hall-chair.is-side { height: 34px; }
.hall-guest { position: absolute; transform-origin: 50% 90%; }
.hall-guest svg, .hall-barista svg { display: block; animation: none; }
.hall-guest.is-in { animation: hall-walk-in 1.6s cubic-bezier(.3,.7,.4,1) both; }
.hall-guest.is-in.habit-0 svg { animation: hall-chat 2.8s ease-in-out 1.6s infinite; }
.hall-guest.is-in.habit-1 svg { animation: hall-nod 3.4s ease-in-out 1.6s infinite; }
.hall-guest.is-in.habit-2 svg { animation: hall-laugh 2.2s ease-in-out 1.6s infinite; }
.hall-guest.is-in.habit-3 svg { animation: hall-sip 4s ease-in-out 1.6s infinite; }
.hall-guest.is-out { animation: hall-walk-out 2s ease-in both; }
@keyframes hall-walk-in { 0% { transform: translate(var(--to-door-x), var(--to-door-y)); opacity: 0 }
  10% { opacity: 1 } 85% { transform: translate(0, -4px) } 100% { transform: translate(0,0); opacity: 1 } }
@keyframes hall-walk-out { 0% { transform: translate(0,0); opacity: 1 } 15% { transform: translate(0,-6px) }
  90% { opacity: 1 } 100% { transform: translate(var(--to-door-x), var(--to-door-y)); opacity: 0 } }
@keyframes hall-chat { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-6deg) } 50% { transform: rotate(4deg) } 75% { transform: rotate(-3deg) } }
@keyframes hall-nod { 0%,60%,100% { transform: translateY(0) } 70% { transform: translateY(2px) } 80% { transform: translateY(0) } 90% { transform: translateY(2px) } }
@keyframes hall-laugh { 0%,100% { transform: translateY(0) scale(1) } 20% { transform: translateY(-3px) scale(1.03) } 40% { transform: translateY(0) } 60% { transform: translateY(-2px) } }
@keyframes hall-sip { 0%,70%,100% { transform: rotate(0) } 78% { transform: rotate(-10deg) translateY(-1px) } 92% { transform: rotate(-10deg) translateY(-1px) } }
.hall-top { position: absolute; left: 22px; top: 46px; width: 116px; height: 36px; border-radius: 50%; z-index: 2;
  background: radial-gradient(ellipse at 45% 35%, #d9a066, #a8693a 65%, #7d4a24); box-shadow: 0 5px 0 #5a341a, 0 12px 14px rgba(0,0,0,.35); }
.hall-table.is-busy .hall-top { box-shadow: 0 5px 0 #5a341a, 0 12px 14px rgba(0,0,0,.35), 0 0 0 3px rgba(252,211,77,.75); }
.hall-cup { position: absolute; top: 6px; width: 9px; height: 9px; border-radius: 0 0 3px 3px; background: #fff; box-shadow: 0 1px 0 #ccc; }
.hall-cup .hall-steam { left: 2px; top: -12px; width: 3px; height: 10px; }
.hall-name { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); font: 900 15px/1 sans-serif; color: #fff7e8;
  text-shadow: 0 1px 2px rgba(0,0,0,.6); white-space: nowrap; max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
.hall-leg { position: absolute; left: 76px; top: 84px; width: 8px; height: 22px; background: #4a2a14; z-index: 1; }
.hall-foot { position: absolute; left: 62px; top: 104px; width: 36px; height: 8px; border-radius: 50%; background: #3a2010; z-index: 1; }
.hall-bubble { position: absolute; left: 50%; top: -10px; transform: translateX(-50%); z-index: 8; white-space: nowrap;
  font: 800 12px sans-serif; color: #3b2416; background: #fde68a; padding: 2px 8px; border-radius: 999px; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
.hall-bubble small { font-weight: 600; opacity: .75; }
.hall-free { position: absolute; left: 50%; top: 112px; transform: translateX(-50%); font: 700 11px sans-serif; color: #fde9c8; opacity: .8; }
@media (prefers-reduced-motion: reduce) {
  .hall *, .hall-waiter { animation: none !important; }
}
`;
