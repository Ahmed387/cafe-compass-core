import { CAST, FloorGuest } from "@/components/floor/FloorGuest";

/** Seats filled from the middle out, so two guests sit face to face in the centre. */
const SEAT_ORDER = [1, 2, 0, 3];
const SEAT_X = ["14%", "34%", "54%", "74%"];

/**
 * One café table as the cashier sees it: wooden top with its name, four chairs, and the guests
 * sitting on them. The whole table is one big button: tap a free table to seat guests and take
 * their order, tap a busy one to add to their order.
 */
export function CafeTable({
  label,
  seated,
  leaving,
  seatedKey,
  leavingKey,
  busy,
  disabled,
  onTap,
  hint,
}: {
  label: string;
  seated: number[];
  leaving: number[];
  seatedKey: string;
  leavingKey: string;
  busy: boolean;
  disabled: boolean;
  onTap: () => void;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={onTap}
      disabled={disabled}
      aria-label={hint}
      title={hint}
      className="group relative mx-auto my-2 block h-[112px] w-full max-w-[190px] rounded-xl outline-none transition focus-visible:ring-2 focus-visible:ring-amber-300 enabled:cursor-pointer enabled:hover:scale-[1.03] disabled:cursor-default"
    >
      {/* soft shadow of the table on the floor */}
      <span className="absolute bottom-0 left-[10%] h-3 w-[80%] rounded-[50%] bg-black/40 blur-[3px]" />

      {/* chair backs, behind everyone */}
      {SEAT_X.map((x, i) => (
        <span
          key={`chair-${i}`}
          className="absolute bottom-[26px] z-0 h-[44px] w-[30px] rounded-t-[12px] border-2 border-b-0 border-[#4a2c17] bg-gradient-to-b from-[#7a4a26] to-[#5a341a] shadow-md"
          style={{ left: x }}
        >
          <span className="absolute inset-x-[5px] top-[6px] h-[3px] rounded bg-[#3a2212]/70" />
          <span className="absolute inset-x-[5px] top-[14px] h-[3px] rounded bg-[#3a2212]/70" />
        </span>
      ))}

      {/* guests sitting on the chairs: shoulders and up show above the table */}
      {seated.map((c, i) => (
        <span
          key={`${seatedKey}-${i}`}
          className="absolute bottom-[30px] z-10"
          style={{ left: `calc(${SEAT_X[SEAT_ORDER[i % 4]!]} - 2px)` }}
        >
          <FloorGuest index={c % CAST.length} state="in" delay={i * 180} />
        </span>
      ))}
      {leaving.map((c, i) => (
        <span
          key={`${leavingKey}-${i}`}
          className="absolute bottom-[30px] z-10"
          style={{ left: `calc(${SEAT_X[SEAT_ORDER[i % 4]!]} - 2px)` }}
        >
          <FloorGuest index={c % CAST.length} state="out" delay={i * 150} />
        </span>
      ))}

      {/* the wooden table top with its name, then its front edge and legs */}
      <span
        className={`absolute bottom-[18px] left-[4%] z-20 flex h-[22px] w-[92%] items-center justify-center rounded-[50%/60%] bg-gradient-to-b from-[#c48a52] via-[#a86e3c] to-[#8a5528] shadow-[0_2px_0_#5e3818] ${busy ? "ring-2 ring-amber-300/70" : ""}`}
      >
        <span className="max-w-[80%] truncate text-sm font-black tracking-wide text-amber-50 drop-shadow">
          {label}
        </span>
        {busy && (
          <span className="absolute -top-1 right-[22%] h-3 w-2.5 rounded-b-md border border-white/70 bg-[#6b3b1f]" />
        )}
      </span>
      <span className="absolute bottom-[4px] left-[18%] z-20 h-[16px] w-[5px] rounded-b bg-[#5e3818]" />
      <span className="absolute bottom-[4px] right-[18%] z-20 h-[16px] w-[5px] rounded-b bg-[#5e3818]" />
    </button>
  );
}
