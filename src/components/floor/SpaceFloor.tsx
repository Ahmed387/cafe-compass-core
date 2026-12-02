/**
 * The floor's 3D space look (owner switch in settings): a moving starfield, planets, a shooting
 * star, and the tables as glowing platforms on a tilted deck. Pure CSS, so it costs nothing to load
 * and still works on the cashier's tablet. Reduced motion keeps the look and stops the movement.
 */
export function SpaceBackdrop() {
  return (
    <div className="space-backdrop" aria-hidden>
      <div className="space-stars space-stars-1" />
      <div className="space-stars space-stars-2" />
      <div className="space-stars space-stars-3" />
      <div className="space-planet space-planet-ringed">
        <span className="space-ring" />
      </div>
      <div className="space-planet space-planet-small" />
      <div className="space-moon" />
      <div className="space-shooting" />
      <div className="space-nebula" />
    </div>
  );
}

/** A slim starry band for busy screens like the cashier: the space look without getting in the way. */
export function SpaceStrip({ ar }: { ar: boolean }) {
  return (
    <div className="space-scene space-strip mb-3" aria-hidden>
      <SpaceBackdrop />
      <span className="space-strip-text">🚀 20s {ar ? "في الفضاء" : "in space"}</span>
    </div>
  );
}

const starLayer = (count: number, seed: number, spread: number) => {
  // Fixed pseudo-random dots so the sky looks the same on every screen and every render.
  let x = seed;
  const rnd = () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
  return Array.from(
    { length: count },
    () =>
      `${Math.round(rnd() * spread)}px ${Math.round(rnd() * spread)}px rgba(255,255,255,${(0.45 + rnd() * 0.55).toFixed(2)})`,
  ).join(",");
};

export const SPACE_FLOOR_CSS = `
.space-scene { position: relative; overflow: hidden; border-radius: 1.5rem; border: 1px solid rgba(125,249,255,.25);
  background: radial-gradient(ellipse at 20% 0%, #2a1460 0%, transparent 55%), radial-gradient(ellipse at 90% 100%, #0b3a5c 0%, transparent 50%), linear-gradient(180deg, #05030f 0%, #0a0820 60%, #050312 100%);
  box-shadow: inset 0 0 80px rgba(80,40,200,.35); }
.space-backdrop { position: absolute; inset: 0; pointer-events: none; }
.space-stars { position: absolute; top: 0; left: 0; width: 1px; height: 1px; border-radius: 50%; background: transparent; }
.space-stars-1 { box-shadow: ${starLayer(120, 7, 2000)}; animation: space-drift 120s linear infinite; }
.space-stars-2 { width: 2px; height: 2px; box-shadow: ${starLayer(50, 29, 2000)}; animation: space-drift 80s linear infinite, space-twinkle 4s ease-in-out infinite; }
.space-stars-3 { width: 3px; height: 3px; box-shadow: ${starLayer(14, 83, 2000)}; animation: space-drift 50s linear infinite, space-twinkle 2.6s ease-in-out infinite; }
@keyframes space-drift { from { transform: translateY(0) } to { transform: translateY(-1000px) } }
@keyframes space-twinkle { 0%,100% { opacity: 1 } 50% { opacity: .5 } }
.space-planet { position: absolute; border-radius: 50%; opacity: .85; }
.space-planet-ringed { width: 120px; height: 120px; top: -30px; right: 6%;
  background: radial-gradient(circle at 35% 30%, #ffd59e, #e0785a 45%, #6b2a5c 100%); box-shadow: 0 0 40px rgba(255,140,90,.45);
  animation: space-spin 40s linear infinite; }
.space-ring { position: absolute; left: -38px; top: 48px; width: 196px; height: 26px; border-radius: 50%;
  border: 3px solid rgba(255,213,158,.55); transform: rotate(-14deg); }
.space-planet-small { width: 46px; height: 46px; bottom: 8%; left: 3%;
  background: radial-gradient(circle at 30% 30%, #9be7ff, #3a6bd8 60%, #1a1f6b); box-shadow: 0 0 24px rgba(125,200,255,.5);
  animation: space-orbit 18s ease-in-out infinite; }
.space-moon { position: absolute; width: 18px; height: 18px; border-radius: 50%; top: 40%; left: 48%;
  background: radial-gradient(circle at 30% 30%, #fff, #a8a8c8); opacity: .55; animation: space-orbit 26s ease-in-out infinite reverse; }
@keyframes space-spin { to { transform: rotate(360deg) } }
@keyframes space-orbit { 0%,100% { transform: translate(0,0) } 50% { transform: translate(30px,-18px) } }
.space-shooting { position: absolute; top: 12%; left: -10%; width: 120px; height: 2px;
  background: linear-gradient(90deg, transparent, #fff); transform: rotate(18deg); opacity: 0; animation: space-shoot 9s ease-in 2s infinite; }
@keyframes space-shoot { 0% { opacity: 0; transform: translate(0,0) rotate(18deg) } 3% { opacity: 1 } 12% { opacity: 0; transform: translate(900px,300px) rotate(18deg) } 100% { opacity: 0 } }
.space-nebula { position: absolute; inset: 0; background: radial-gradient(circle at 70% 60%, rgba(255,107,214,.12), transparent 40%), radial-gradient(circle at 30% 80%, rgba(125,249,255,.10), transparent 40%); }

/* cashier: a 44px band, nothing more */
.space-strip { height: 44px; display: flex; align-items: center; padding: 0 16px; border-radius: 1rem; }
.space-strip .space-planet-ringed { width: 60px; height: 60px; top: -18px; right: auto; left: 10%; }
.space-strip .space-ring { left: -20px; top: 24px; width: 100px; height: 14px; border-width: 2px; }
.space-strip .space-planet-small { display: none; }
.space-strip-text { position: relative; z-index: 1; font-weight: 800; font-size: 13px; letter-spacing: .04em; color: #bdf3ff; text-shadow: 0 0 10px rgba(125,249,255,.7); }

/* QR menu: the sky sits behind the whole page, the menu floats on it */
.space-sky { position: fixed; inset: 0; z-index: 0; border-radius: 0; border: 0; }
.space-qr { background: transparent !important; }
.space-qr > section, .space-qr > footer { position: relative; z-index: 1; }
.space-qr > section:not(:first-of-type), .space-qr > footer { background: rgba(6,4,22,.45) !important; }
.space-qr article { border-color: rgba(125,249,255,.28) !important; background-color: rgba(22,16,60,.72) !important;
  box-shadow: 0 0 22px -10px rgba(125,249,255,.6) !important; }
.space-qr article:hover { border-color: rgba(255,107,214,.7) !important; box-shadow: 0 0 26px -6px rgba(255,107,214,.65) !important; }
.space-qr h2 { text-shadow: 0 0 14px rgba(125,249,255,.45); }

/* the deck: tilted back so the tables read as platforms in 3D */
.space-deck { position: relative; z-index: 1; perspective: 1400px; }
.space-deck-grid { transform: rotateX(14deg); transform-origin: 50% 0; transform-style: preserve-3d; }
.space-table { border-color: rgba(125,249,255,.35) !important; background: linear-gradient(160deg, rgba(40,30,110,.55), rgba(10,10,40,.75)) !important;
  backdrop-filter: blur(3px); transform-style: preserve-3d; animation: space-hover 6s ease-in-out infinite;
  box-shadow: 0 18px 30px -12px rgba(0,0,0,.8), 0 0 0 1px rgba(125,249,255,.08) inset; }
.space-table-busy { border-color: rgba(255,107,214,.75) !important; background: linear-gradient(160deg, rgba(110,30,120,.55), rgba(20,10,50,.8)) !important;
  box-shadow: 0 0 28px -4px rgba(255,107,214,.6), 0 18px 30px -12px rgba(0,0,0,.8) !important; }
@keyframes space-hover { 0%,100% { transform: translateZ(0) translateY(0) } 50% { transform: translateZ(18px) translateY(-4px) } }
.space-table:hover { animation-play-state: paused; transform: translateZ(30px) translateY(-6px); }
.space-label { color: #bdf3ff !important; text-shadow: 0 0 10px rgba(125,249,255,.8); }
/* the platform the guests stand on */
.space-pad { background: radial-gradient(ellipse at 50% 40%, #7df9ff 0%, #3a3ad8 55%, #1a1050 100%) !important;
  box-shadow: 0 0 22px rgba(125,249,255,.7), 0 6px 0 #120a3a !important; }
.space-pad-busy { background: radial-gradient(ellipse at 50% 40%, #ffb3ec 0%, #c03fa6 55%, #3a0f4a 100%) !important;
  box-shadow: 0 0 26px rgba(255,107,214,.8), 0 6px 0 #2a0830 !important; }
@media (prefers-reduced-motion: reduce) {
  .space-stars, .space-planet, .space-moon, .space-shooting, .space-table { animation: none !important; }
}
`;
