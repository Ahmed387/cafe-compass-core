/**
 * The 20s floor cast: original anime-style guests drawn in SVG (not any existing character).
 * Each one walks in and sits when a table opens, and gets up and walks out when it pays.
 */
export const CAST = [
  { hair: "#2b2118", style: 0, shirt: "#c9a24b", skin: "#f1c9a5", name: "Nour" },
  { hair: "#7a3e1d", style: 1, shirt: "#3f6e8c", skin: "#e8b48f", name: "Yassin" },
  { hair: "#111827", style: 2, shirt: "#8c3f5a", skin: "#f3d2b3", name: "Salma" },
  { hair: "#d9a441", style: 1, shirt: "#2f7a5b", skin: "#f1c9a5", name: "Omar" },
  { hair: "#5b2a86", style: 0, shirt: "#e07a5f", skin: "#d9a07a", name: "Laila" },
  { hair: "#3b3b3b", style: 2, shirt: "#5e60ce", skin: "#e8b48f", name: "Karim" },
  { hair: "#a33b20", style: 0, shirt: "#264653", skin: "#f3d2b3", name: "Mariam" },
  { hair: "#1f2937", style: 1, shirt: "#b5838d", skin: "#c68a63", name: "Ziad" },
] as const;

const HAIR_PATHS = [
  // long, with side bangs
  "M14 20 Q14 6 30 6 Q46 6 46 20 L48 40 Q44 30 42 22 Q30 26 18 20 Q16 30 12 40 Z",
  // short spiky
  "M14 22 L16 10 L22 14 L26 5 L31 12 L36 5 L39 13 L45 9 L46 22 Q30 16 14 22 Z",
  // bob with a fringe
  "M13 24 Q12 7 30 7 Q48 7 47 24 L47 32 Q44 26 44 20 Q30 22 16 20 Q16 26 13 32 Z",
];

export function FloorGuest({
  index,
  state,
  delay = 0,
}: {
  index: number;
  state: "in" | "out";
  delay?: number;
}) {
  const c = CAST[index % CAST.length]!;
  return (
    <svg
      viewBox="0 0 60 80"
      className={state === "in" ? "floor-guest-in" : "floor-guest-out"}
      style={{ animationDelay: `${delay}ms` }}
      width="34"
      height="46"
      aria-hidden
    >
      {/* body */}
      <path d="M16 78 Q16 52 30 50 Q44 52 44 78 Z" fill={c.shirt} />
      {/* neck */}
      <rect x="26" y="42" width="8" height="9" rx="3" fill={c.skin} />
      {/* head */}
      <ellipse cx="30" cy="25" rx="16" ry="18" fill={c.skin} />
      {/* hair */}
      <path d={HAIR_PATHS[c.style]} fill={c.hair} />
      {/* big anime eyes */}
      <ellipse cx="23.5" cy="27" rx="3.2" ry="4.2" fill="#1b1b1b" />
      <ellipse cx="36.5" cy="27" rx="3.2" ry="4.2" fill="#1b1b1b" />
      <circle cx="24.6" cy="25.4" r="1.2" fill="#fff" />
      <circle cx="37.6" cy="25.4" r="1.2" fill="#fff" />
      {/* blush and smile */}
      <ellipse cx="19.5" cy="33" rx="2.4" ry="1.3" fill="#f08c8c" opacity="0.55" />
      <ellipse cx="40.5" cy="33" rx="2.4" ry="1.3" fill="#f08c8c" opacity="0.55" />
      <path
        d="M27 35 Q30 37.5 33 35"
        stroke="#7a3b2e"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Keyframes for the cast; mounted once on the floor page. Reduced motion just shows them. */
export const FLOOR_GUEST_CSS = `
@keyframes floor-walk-in { 0% { transform: translateX(-60px) translateY(0); opacity: 0 } 60% { transform: translateX(0) translateY(-4px); opacity: 1 } 80% { transform: translateY(2px) } 100% { transform: translateY(0) } }
@keyframes floor-walk-out { 0% { transform: translateY(0); opacity: 1 } 25% { transform: translateY(-6px) } 100% { transform: translateX(70px); opacity: 0 } }
@keyframes floor-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.5px) } }
.floor-guest-in { animation: floor-walk-in 1.1s ease-out both, floor-bob 3.2s ease-in-out 1.2s infinite; }
.floor-guest-out { animation: floor-walk-out 1.4s ease-in both; }
@media (prefers-reduced-motion: reduce) { .floor-guest-in, .floor-guest-out { animation: none; } }
`;
