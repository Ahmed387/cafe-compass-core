import type { CSSProperties } from "react";

import { CAST, FloorGuest } from "@/components/floor/FloorGuest";
import type { TableStage } from "@/lib/floor";

/**
 * The whole café as one living hall: the coffee bar with its barista at the back, warm lamps,
 * plants, the entrance, and every table in its place. Each table tells its story with movement:
 * guests walk in → a waiter takes the order → the ticket flies to the bar → the barista makes it →
 * the waiter brings the tray ("تم التسليم") → they pay ("تم الدفع") and walk out.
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
  stage: TableStage | null;
  /** Changes with every round, so the ticket and the tray animate again for a new round. */
  round: number;
};

const BAR_H = 168;
const ROW_H = 168;
// Seats around a table: two behind it, one at each end.
const SEATS = [
  { x: 46, y: 4, z: 1 },
  { x: 86, y: 4, z: 1 },
  { x: 4, y: 26, z: 3 },
  { x: 128, y: 26, z: 3 },
];
const CHAIR_COLORS = ["#b5473a", "#2f6f6a", "#c4892f", "#4b5aa8"];

export function hallLayout(count: number) {
  const cols = count <= 4 ? count || 1 : count <= 9 ? 3 : count <= 16 ? 4 : 5;
  const rows = Math.ceil(count / cols);
  return { cols, rows, height: BAR_H + rows * ROW_H + 64 };
}

const STAGE_TEXT: Record<TableStage, { ar: string; en: string }> = {
  ordering: { ar: "بيطلبوا 📝", en: "Ordering 📝" },
  preparing: { ar: "بيتحضّر ☕", en: "Preparing ☕" },
  served: { ar: "تم التسليم ✓", en: "Served ✓" },
};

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
  const barBusy = tables.some((t) => t.stage === "preparing");
  return (
    <div className={`hall ${barBusy ? "bar-busy" : ""}`} style={{ height }} dir="ltr">
      <style>{HALL_CSS}</style>
      <HallBackdrop ar={ar} />
      <span className="hall-waiter-roam" aria-hidden>
        <Waiter tray />
      </span>

      {tables.map((t, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const stagger = cols > 1 ? (row % 2 ? 3.5 : -3.5) : 0;
        const left = 8 + (col + 0.5) * (84 / cols) + stagger;
        const top = BAR_H + row * ROW_H;
        const style = {
          left: `${left}%`,
          top,
          // the door (bottom right) and the bar (top centre), seen from this table
          "--door-x": `${93 - left}cqw`,
          "--door-y": `${height - top - 30}px`,
          "--bar-x": `${50 - left}cqw`,
          "--bar-y": `${108 - top}px`,
        } as CSSProperties;
        const busy = Boolean(t.id);
        const stage = t.stage;
        return (
          <button
            key={t.label}
            type="button"
            className={`hall-table ${busy ? "is-busy" : ""} ${stage ? `stage-${stage}` : ""}`}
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
            <span className="hall-rug" />
            {SEATS.map((s, k) => (
              <span
                key={`c${k}`}
                className={`hall-chair ${k >= 2 ? "is-side" : ""}`}
                style={
                  {
                    left: s.x + 4,
                    top: s.y + 16,
                    zIndex: s.z - 1,
                    "--seat": CHAIR_COLORS[(i + k) % CHAIR_COLORS.length],
                  } as CSSProperties
                }
              />
            ))}

            {t.seated.slice(0, 4).map((c, k) => {
              const s = SEATS[k]!;
              return (
                <span
                  key={`${t.id}-${k}`}
                  className={`hall-guest is-in habit-${(c + k) % 4}`}
                  style={{ left: s.x, top: s.y, zIndex: s.z, animationDelay: `${k * 0.3}s` }}
                >
                  <FloorGuest index={c % CAST.length} state="in" delay={0} />
                </span>
              );
            })}
            {t.leaving.slice(0, 4).map((c, k) => {
              const s = SEATS[k]!;
              return (
                <span
                  key={`${t.leavingId}-out-${k}`}
                  className="hall-guest is-out"
                  style={{ left: s.x, top: s.y, zIndex: 6, animationDelay: `${0.9 + k * 0.25}s` }}
                >
                  <FloorGuest index={c % CAST.length} state="in" delay={0} />
                </span>
              );
            })}

            {/* the table: cups appear once the order is served */}
            <span className="hall-top">
              {stage === "served" &&
                t.seated.slice(0, 4).map((_, k) => (
                  <span
                    key={`cup${t.round}-${k}`}
                    className="hall-cup"
                    style={{ left: 26 + k * 19, animationDelay: `${2.1 + k * 0.12}s` }}
                  >
                    <span className="hall-steam" style={{ animationDelay: `${k * 0.7}s` }} />
                  </span>
                ))}
              <span className="hall-name">{t.label}</span>
            </span>
            <span className="hall-leg" />
            <span className="hall-foot" />

            {/* the story of the order */}
            {stage === "ordering" && (
              <span className="hall-waiter-note" aria-hidden>
                <Waiter pad />
              </span>
            )}
            {stage === "preparing" && (
              <span key={`ticket-${t.round}`} className="hall-ticket" aria-hidden>
                🧾
              </span>
            )}
            {stage === "served" && (
              <span key={`tray-${t.round}`} className="hall-delivery" aria-hidden>
                <Waiter tray />
              </span>
            )}
            {t.leaving.length > 0 && (
              <span key={`paid-${t.leavingId}`} className="hall-paid">
                {ar ? "تم الدفع 💵" : "Paid 💵"}
              </span>
            )}

            {busy ? (
              <span className="hall-bubble" dir={ar ? "rtl" : "ltr"}>
                <b>{t.total}</b>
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
            {stage && (
              <span
                key={`st-${stage}-${t.round}`}
                className={`hall-stage is-${stage}`}
                dir={ar ? "rtl" : "ltr"}
              >
                {stage === "preparing" && <span className="hall-ring" />}
                {ar ? STAGE_TEXT[stage].ar : STAGE_TEXT[stage].en}
              </span>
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
      <div className="hall-wall">
        <div className="hall-window" style={{ left: "4%" }}>
          <span className="hall-cloud" />
          <span className="hall-cloud small" style={{ animationDelay: "-11s" }} />
        </div>
        <div className="hall-window" style={{ left: "19%" }}>
          <span className="hall-cloud" style={{ animationDelay: "-7s" }} />
        </div>
        <div className="hall-board">
          <b>MENU</b>
          <i />
          <i />
          <i />
        </div>
        <div className="hall-sign">
          20s <small>SPECIALTY COFFEE</small>
        </div>
        <div className="hall-frame" style={{ right: "22%" }} />
        <div className="hall-window" style={{ right: "4%" }}>
          <span className="hall-cloud" style={{ animationDelay: "-3s" }} />
        </div>
        <div className="hall-bar">
          <span className="hall-pendant" style={{ left: "18%" }} />
          <span className="hall-pendant" style={{ left: "50%" }} />
          <span className="hall-pendant" style={{ left: "82%" }} />
          <span className="hall-barista">
            <FloorGuest index={5} state="in" />
          </span>
          <span className="hall-machine">
            <span className="hall-steam big" />
            <span className="hall-steam big" style={{ animationDelay: "1.1s", left: 30 }} />
            <span className="hall-light" />
          </span>
          <span className="hall-grinder" />
          <span className="hall-cakes" />
          <span className="hall-counter" />
        </div>
      </div>
      {[12, 37, 63, 88].map((x, i) => (
        <span
          key={x}
          className="hall-lamp"
          style={{ left: `${x}%`, animationDelay: `${i * -1.3}s` }}
        >
          <span className="hall-glow" />
        </span>
      ))}
      <span className="hall-plant" style={{ left: 10, bottom: 18 }} />
      <span className="hall-plant tall" style={{ left: 8, top: 132 }} />
      <span className="hall-plant tall" style={{ right: 8, top: 132 }} />
      <span className="hall-door">
        <span>{ar ? "المدخل" : "Entrance"}</span>
      </span>
      <span className="hall-vignette" />
    </div>
  );
}

/** The 20s waiter: white shirt, brown apron, bow tie. With a tray of drinks or a notepad. */
function Waiter({ tray = false, pad = false }: { tray?: boolean; pad?: boolean }) {
  return (
    <svg viewBox="0 0 64 92" width="40" height="58" className="hall-waiter-svg">
      {tray && (
        <g className="hall-tray">
          <rect x="32" y="32" width="28" height="3" rx="1.5" fill="#cfcfcf" />
          <rect x="36" y="24" width="7" height="8" rx="2" fill="#fff" />
          <rect x="47" y="24" width="7" height="8" rx="2" fill="#fff" />
          <path d="M38 24 h3 M49 24 h3" stroke="#7a4a26" strokeWidth="2" />
        </g>
      )}
      {pad && (
        <g className="hall-pad">
          <rect x="38" y="44" width="12" height="15" rx="1.5" fill="#fffbe8" stroke="#c9b98a" />
          <path d="M40 48 h8 M40 51 h8 M40 54 h5" stroke="#9a8a60" strokeWidth="1" />
          <path
            className="hall-pencil"
            d="M50 42 L44 54"
            stroke="#e0a030"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      )}
      <path
        d={tray ? "M42 46 L48 35" : "M42 50 L44 56"}
        stroke="#f1c9a5"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <rect className="hall-leg-a" x="22" y="70" width="6" height="20" rx="3" fill="#2b2b2b" />
      <rect className="hall-leg-b" x="33" y="70" width="6" height="20" rx="3" fill="#2b2b2b" />
      <path d="M16 74 Q16 48 31 46 Q46 48 46 74 Z" fill="#fafafa" />
      <path d="M21 58 L41 58 L43 77 L19 77 Z" fill="#6b3f20" />
      <rect x="27" y="40" width="8" height="8" rx="3" fill="#f1c9a5" />
      <ellipse cx="31" cy="25" rx="15" ry="17" fill="#f1c9a5" />
      <path d="M16 22 Q16 7 31 7 Q46 7 46 22 Q39 14 31 17 Q23 14 16 22 Z" fill="#1f1a17" />
      <ellipse cx="25" cy="27" rx="3" ry="4" fill="#1b1b1b" />
      <ellipse cx="37" cy="27" rx="3" ry="4" fill="#1b1b1b" />
      <circle cx="26" cy="25.5" r="1.1" fill="#fff" />
      <circle cx="38" cy="25.5" r="1.1" fill="#fff" />
      <ellipse cx="21" cy="32" rx="2.2" ry="1.2" fill="#f08c8c" opacity=".5" />
      <ellipse cx="41" cy="32" rx="2.2" ry="1.2" fill="#f08c8c" opacity=".5" />
      <path
        d="M28 34 Q31 36.5 34 34"
        stroke="#7a3b2e"
        strokeWidth="1.3"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M27 47 L31 49 L35 47 L35 51 L31 49 L27 51 Z" fill="#b5473a" />
    </svg>
  );
}

export const HALL_CSS = `
.hall { position: relative; width: 100%; overflow: hidden; border-radius: 1.5rem; container-type: inline-size;
  border: 1px solid #4a2c17; box-shadow: 0 20px 40px -20px rgba(0,0,0,.6);
  background:
    linear-gradient(90deg, rgba(255,255,255,.035) 50%, transparent 50%) 0 0 / 120px 120px,
    repeating-linear-gradient(90deg, rgba(40,20,8,.22) 0 2px, transparent 2px 60px),
    repeating-linear-gradient(0deg, rgba(40,20,8,.16) 0 2px, transparent 2px 30px),
    linear-gradient(180deg, #b07a4a 0%, #9a663a 45%, #82532e 100%); }
.hall-backdrop { position: absolute; inset: 0; pointer-events: none; }
.hall-vignette { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 40%, transparent 55%, rgba(30,15,5,.45) 100%); }
.hall-wall { position: absolute; inset: 0 0 auto 0; height: 132px;
  background: linear-gradient(180deg, #f4e9d8 0%, #eadbc2 62%, #3e2717 62%, #4c301b 100%); }
.hall-wall::after { content: ""; position: absolute; left: 0; right: 0; top: 62%; height: 4px; background: #c79a62; }
.hall-window { position: absolute; top: 12px; width: 12%; height: 58px; border: 5px solid #5a361d; border-radius: 8px 8px 4px 4px; overflow: hidden;
  background: linear-gradient(180deg, #8fc9ee, #d6eefb); box-shadow: inset 0 0 0 2px #f4e9d8; }
.hall-window::after { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 3px; background: #5a361d; }
.hall-cloud { position: absolute; top: 12px; left: -44px; width: 40px; height: 14px; background: #fff; border-radius: 10px;
  box-shadow: 13px -6px 0 2px #fff; animation: hall-cloud 22s linear infinite; }
.hall-cloud.small { top: 30px; transform: scale(.6); }
@keyframes hall-cloud { to { left: 120% } }
.hall-board { position: absolute; left: 33%; top: 10px; width: 9%; height: 56px; background: #2d2a26; border: 4px solid #6b3f20; border-radius: 4px;
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding-top: 4px; }
.hall-board b { font: 800 10px sans-serif; color: #f4e9d8; letter-spacing: .1em; }
.hall-board i { display: block; width: 70%; height: 3px; border-radius: 2px; background: rgba(244,233,216,.55); }
.hall-sign { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); font: 900 30px/1 Georgia, serif; color: #6b3f20; text-align: center;
  text-shadow: 0 0 14px rgba(255,190,90,.65); animation: hall-neon 4s ease-in-out infinite; }
.hall-sign small { display: block; font: 700 8px/1.6 sans-serif; letter-spacing: .25em; color: #8a5a33; }
@keyframes hall-neon { 0%,100% { opacity: 1 } 50% { opacity: .85 } }
.hall-frame { position: absolute; top: 14px; width: 7%; height: 44px; border: 4px solid #c79a62; border-radius: 3px;
  background: linear-gradient(135deg, #e8b04b, #b5473a 55%, #2f6f6a); }
.hall-bar { position: absolute; left: 35%; width: 30%; top: 70px; height: 62px; }
.hall-counter { position: absolute; inset: 24px -2% 0 -2%; z-index: 4; border-radius: 8px 8px 0 0;
  background: linear-gradient(180deg, #d9b07a 0 7px, #6b3f20 7px, #4a2a14); box-shadow: 0 6px 12px rgba(0,0,0,.35); }
.hall-pendant { position: absolute; top: -70px; width: 2px; height: 62px; background: #2a1a0e; z-index: 5; }
.hall-pendant::after { content: ""; position: absolute; left: -9px; bottom: -10px; width: 20px; height: 12px; border-radius: 10px 10px 2px 2px;
  background: #e8b04b; box-shadow: 0 8px 22px 6px rgba(255,200,110,.55); }
.hall-machine { position: absolute; left: 6%; top: 2px; width: 50px; height: 24px; z-index: 5; border-radius: 5px;
  background: linear-gradient(180deg, #e2e2e2, #9a9a9a); box-shadow: inset 0 -4px 0 #777; }
.hall-light { position: absolute; right: 6px; top: 6px; width: 5px; height: 5px; border-radius: 50%; background: #5ad06a; box-shadow: 0 0 6px #5ad06a; }
.hall.bar-busy .hall-light { background: #ffb020; box-shadow: 0 0 8px #ffb020; animation: hall-blink .6s steps(2) infinite; }
@keyframes hall-blink { 50% { opacity: .3 } }
.hall-grinder { position: absolute; left: 26%; top: 0; width: 14px; height: 26px; z-index: 5; border-radius: 6px 6px 2px 2px;
  background: linear-gradient(180deg, #5a361d 0 40%, #2d2d2d 40%); }
.hall-cakes { position: absolute; right: 6%; top: 4px; width: 46px; height: 22px; z-index: 5; border-radius: 12px 12px 2px 2px;
  background: radial-gradient(circle at 25% 70%, #f2c6d2 0 6px, transparent 7px), radial-gradient(circle at 55% 70%, #8a5a33 0 6px, transparent 7px),
    radial-gradient(circle at 82% 70%, #f4e3a1 0 6px, transparent 7px), rgba(220,240,255,.35); border: 1px solid rgba(255,255,255,.7); }
.hall-barista { position: absolute; left: 50%; top: -18px; z-index: 3; transform: translateX(-50%) scale(.9); animation: hall-barista 3s ease-in-out infinite; }
.hall.bar-busy .hall-barista { animation-duration: .9s; }
@keyframes hall-barista { 0%,100% { transform: translateX(-50%) scale(.9) rotate(-3deg) } 50% { transform: translateX(-40%) scale(.9) rotate(4deg) } }
.hall-steam { position: absolute; left: 12px; top: -10px; width: 4px; height: 12px; border-radius: 4px; background: rgba(255,255,255,.8);
  animation: hall-steam 2.2s ease-out infinite; }
.hall-steam.big { width: 6px; height: 18px; top: -18px; }
.hall.bar-busy .hall-steam.big { animation-duration: 1s; }
@keyframes hall-steam { 0% { transform: translateY(4px) scaleY(.6); opacity: 0 } 30% { opacity: .9 } 100% { transform: translateY(-14px) translateX(3px) scaleY(1.2); opacity: 0 } }
.hall-lamp { position: absolute; top: 0; width: 2px; height: 30px; background: #2a1a0e; transform-origin: top center; animation: hall-swing 5s ease-in-out infinite; z-index: 1; }
.hall-lamp::after { content: ""; position: absolute; left: -12px; top: 28px; width: 26px; height: 13px; border-radius: 14px 14px 3px 3px; background: #2f6f6a; }
.hall-glow { position: absolute; left: -46px; top: 38px; width: 94px; height: 80px; border-radius: 50%;
  background: radial-gradient(ellipse at top, rgba(255,214,140,.5), transparent 70%); }
@keyframes hall-swing { 0%,100% { transform: rotate(-3deg) } 50% { transform: rotate(3deg) } }
.hall-plant { position: absolute; width: 36px; height: 48px; border-radius: 0 0 6px 6px; transform-origin: bottom center; animation: hall-sway 6s ease-in-out infinite;
  background: radial-gradient(circle at 50% 20%, #5aa955 0 14px, transparent 15px), radial-gradient(circle at 22% 36%, #3f8a3a 0 11px, transparent 12px),
    radial-gradient(circle at 78% 36%, #6cbf62 0 11px, transparent 12px), linear-gradient(180deg, transparent 60%, #c4732d 60%, #a65a1d); }
.hall-plant.tall { height: 64px; width: 40px; }
@keyframes hall-sway { 0%,100% { transform: rotate(-2deg) } 50% { transform: rotate(2deg) } }
.hall-door { position: absolute; right: 16px; bottom: 0; width: 84px; height: 12px; border-radius: 6px 6px 0 0; background: #2f6f6a; }
.hall-door span { position: absolute; left: 50%; top: -20px; transform: translateX(-50%); font: 700 11px sans-serif; color: #fff; background: #2f6f6a; padding: 2px 10px; border-radius: 6px; white-space: nowrap; }

/* the roaming waiter walks the aisle in front of the bar */
.hall-waiter-roam { position: absolute; top: 118px; left: 4%; z-index: 40; animation: hall-patrol 18s linear infinite; }
.hall-waiter-svg { display: block; animation: hall-step .45s ease-in-out infinite; overflow: visible; }
@keyframes hall-patrol { 0% { left: 4%; transform: scaleX(1) } 48% { left: 90%; transform: scaleX(1) } 50% { left: 90%; transform: scaleX(-1) }
  98% { left: 4%; transform: scaleX(-1) } 100% { left: 4%; transform: scaleX(1) } }
@keyframes hall-step { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
.hall-leg-a { animation: hall-leg .45s ease-in-out infinite; transform-origin: 25px 70px; }
.hall-leg-b { animation: hall-leg .45s ease-in-out infinite reverse; transform-origin: 36px 70px; }
@keyframes hall-leg { 0%,100% { transform: rotate(12deg) } 50% { transform: rotate(-12deg) } }

/* a table */
.hall-table { position: absolute; width: 166px; height: 132px; transform: translateX(-50%); border: 0; background: none; padding: 0; cursor: pointer; z-index: 10;
  transition: filter .2s, transform .2s; }
.hall-table:disabled { cursor: default; }
.hall-table:not(:disabled):hover { filter: brightness(1.1) drop-shadow(0 0 12px rgba(255,210,140,.6)); transform: translateX(-50%) translateY(-3px); }
.hall-table:focus-visible { outline: 3px solid #fcd34d; outline-offset: 4px; border-radius: 18px; }
.hall-rug { position: absolute; left: -2px; top: 36px; width: 170px; height: 84px; border-radius: 50%;
  background: radial-gradient(ellipse, rgba(120,40,30,.28), rgba(120,40,30,.12) 60%, transparent 72%); }
.hall-chair { position: absolute; width: 28px; height: 40px; border-radius: 11px 11px 4px 4px;
  background: linear-gradient(180deg, var(--seat) 0 55%, #3f2210 55%); box-shadow: inset 0 -5px 0 rgba(0,0,0,.25), 0 2px 3px rgba(0,0,0,.3); }
.hall-chair.is-side { height: 34px; }
.hall-guest { position: absolute; transform-origin: 50% 90%; }
.hall-guest svg, .hall-barista svg { display: block; animation: none; }
.hall-guest.is-in { animation: hall-walk-in 1.8s cubic-bezier(.3,.7,.4,1) both; }
.hall-guest.is-in.habit-0 svg { animation: hall-chat 2.8s ease-in-out 1.8s infinite; }
.hall-guest.is-in.habit-1 svg { animation: hall-nod 3.4s ease-in-out 1.8s infinite; }
.hall-guest.is-in.habit-2 svg { animation: hall-laugh 2.2s ease-in-out 1.8s infinite; }
.hall-guest.is-in.habit-3 svg { animation: hall-sip 4s ease-in-out 1.8s infinite; }
.hall-guest.is-out { animation: hall-walk-out 2.2s ease-in both; }
@keyframes hall-walk-in { 0% { transform: translate(var(--door-x), var(--door-y)); opacity: 0 } 8% { opacity: 1 }
  85% { transform: translate(0, -5px) } 100% { transform: translate(0,0); opacity: 1 } }
@keyframes hall-walk-out { 0% { transform: translate(0,0); opacity: 1 } 15% { transform: translate(0,-7px) } 90% { opacity: 1 }
  100% { transform: translate(var(--door-x), var(--door-y)); opacity: 0 } }
@keyframes hall-chat { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-6deg) } 50% { transform: rotate(4deg) } 75% { transform: rotate(-3deg) } }
@keyframes hall-nod { 0%,60%,100% { transform: translateY(0) } 70% { transform: translateY(2px) } 80% { transform: translateY(0) } 90% { transform: translateY(2px) } }
@keyframes hall-laugh { 0%,100% { transform: translateY(0) scale(1) } 20% { transform: translateY(-3px) scale(1.04) } 40% { transform: translateY(0) } 60% { transform: translateY(-2px) } }
@keyframes hall-sip { 0%,70%,100% { transform: rotate(0) } 78%,92% { transform: rotate(-10deg) translateY(-1px) } }
.hall-top { position: absolute; left: 24px; top: 48px; width: 118px; height: 38px; border-radius: 50%; z-index: 2;
  background: radial-gradient(ellipse at 42% 32%, #f0e6d6 0 28%, #e2d3bb 29% 31%, transparent 32%),
    radial-gradient(ellipse at 45% 35%, #dca56b, #b27440 62%, #8a5228); box-shadow: 0 5px 0 #5e3518, 0 14px 14px rgba(0,0,0,.3); }
.hall-table.is-busy .hall-top { box-shadow: 0 5px 0 #5e3518, 0 14px 14px rgba(0,0,0,.3), 0 0 0 3px rgba(252,211,77,.8), 0 0 18px rgba(252,211,77,.45); }
.hall-cup { position: absolute; top: 5px; width: 10px; height: 10px; border-radius: 0 0 4px 4px; background: #fff; box-shadow: 0 1px 0 #bbb;
  animation: hall-pop .35s cubic-bezier(.3,1.6,.5,1) both; }
.hall-cup::before { content: ""; position: absolute; inset: 1px 1px auto 1px; height: 3px; border-radius: 50%; background: #6b3f20; }
.hall-cup .hall-steam { left: 3px; top: -12px; width: 3px; height: 10px; }
@keyframes hall-pop { 0% { transform: scale(0) } 100% { transform: scale(1) } }
.hall-name { position: absolute; left: 50%; top: 52%; transform: translate(-50%, -50%); font: 900 15px/1 sans-serif; color: #5a341a;
  white-space: nowrap; max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
.hall-leg { position: absolute; left: 79px; top: 88px; width: 8px; height: 24px; background: #4a2a14; z-index: 1; }
.hall-foot { position: absolute; left: 64px; top: 108px; width: 38px; height: 8px; border-radius: 50%; background: #3a2010; z-index: 1; }

/* labels: total + time on top, stage pill below */
.hall-bubble { position: absolute; left: 50%; top: -14px; transform: translateX(-50%); z-index: 9; white-space: nowrap;
  font: 600 12px sans-serif; color: #3b2416; background: #fff6e0; padding: 2px 10px; border-radius: 999px; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
.hall-bubble b { font-weight: 900; color: #8a3b12; }
.hall-bubble small { opacity: .7; }
.hall-free { position: absolute; left: 50%; top: 118px; transform: translateX(-50%); font: 700 11px sans-serif; color: #fff1da; opacity: .75; }
.hall-stage { position: absolute; left: 50%; top: 116px; transform: translateX(-50%); z-index: 9; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;
  font: 800 11px sans-serif; padding: 2px 10px; border-radius: 999px; color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.3);
  animation: hall-pill .4s cubic-bezier(.3,1.6,.5,1) both; }
@keyframes hall-pill { 0% { transform: translateX(-50%) scale(0) } 100% { transform: translateX(-50%) scale(1) } }
.hall-stage.is-ordering { background: #3b6fd6; }
.hall-stage.is-preparing { background: #e08a1e; }
.hall-stage.is-served { background: #2e9d5b; }
.hall-ring { width: 10px; height: 10px; border-radius: 50%; border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; animation: hall-spin .8s linear infinite; }
@keyframes hall-spin { to { transform: rotate(360deg) } }

/* the story of an order */
.hall-waiter-note { position: absolute; left: 150px; top: 30px; z-index: 7; animation: hall-come 1.6s ease-out 1.2s both; }
.hall-waiter-note .hall-waiter-svg { animation: none; }
.hall-pencil { animation: hall-write .5s ease-in-out infinite; transform-origin: 50px 42px; }
@keyframes hall-write { 0%,100% { transform: rotate(0) } 50% { transform: rotate(-14deg) } }
@keyframes hall-come { 0% { transform: translate(calc(var(--bar-x) * .9), var(--bar-y)); opacity: 0 } 15% { opacity: 1 } 100% { transform: translate(0,0); opacity: 1 } }
.hall-ticket { position: absolute; left: 70px; top: 30px; z-index: 30; font-size: 20px; animation: hall-fly 1.6s cubic-bezier(.4,0,.6,1) .2s both; }
@keyframes hall-fly { 0% { transform: translate(0,0) scale(1) rotate(0); opacity: 1 } 60% { opacity: 1 }
  100% { transform: translate(var(--bar-x), var(--bar-y)) scale(.4) rotate(360deg); opacity: 0 } }
.hall-delivery { position: absolute; left: 150px; top: 26px; z-index: 30; animation: hall-deliver 3.4s ease-in-out both; }
@keyframes hall-deliver { 0% { transform: translate(var(--bar-x), var(--bar-y)); opacity: 0 } 6% { opacity: 1 } 55% { transform: translate(0,0) }
  75% { transform: translate(0,0); opacity: 1 } 100% { transform: translate(calc(var(--bar-x) * .5), calc(var(--bar-y) * .5)); opacity: 0 } }
.hall-paid { position: absolute; left: 50%; top: 20px; z-index: 30; transform: translateX(-50%); white-space: nowrap; font: 900 13px sans-serif; color: #3b2416;
  background: #fcd34d; padding: 3px 12px; border-radius: 999px; box-shadow: 0 4px 12px rgba(0,0,0,.35); animation: hall-paid 2.4s ease-out both; }
@keyframes hall-paid { 0% { transform: translate(-50%, 10px) scale(.5); opacity: 0 } 15% { transform: translate(-50%, 0) scale(1.1); opacity: 1 }
  70% { transform: translate(-50%, -6px) scale(1); opacity: 1 } 100% { transform: translate(-50%, -26px); opacity: 0 } }
@media (prefers-reduced-motion: reduce) { .hall * { animation: none !important; } }
`;
