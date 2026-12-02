import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Armchair, Clock, Minus, Plus, Receipt, Settings2, UtensilsCrossed } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CAST, FLOOR_GUEST_CSS, FloorGuest } from "@/components/floor/FloorGuest";
import { SPACE_FLOOR_CSS, SpaceBackdrop } from "@/components/floor/SpaceFloor";
import { NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  floorConfig,
  castFor,
  floorLabels,
  minutesSince,
  nextExtraLabel,
  sessionItemCount,
  sessionTotal,
  type TableSession,
} from "@/lib/floor";
import { formatMoney, friendlyError } from "@/lib/format";
import { fetchPosSettings } from "@/lib/pos-settings";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/floor")({
  head: () => ({ meta: [{ title: "Floor — 20s Coffee" }] }),
  component: FloorPage,
});

// The table is new; the generated database types catch up on the next type generation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sessionsTable = (): any =>
  (supabase as unknown as { from: (t: string) => unknown }).from("table_sessions");

function FloorPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { me, can, currentBranchId } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const canView = can("pos.view");
  const canOrder = can("pos.create_order");
  const canConfigure = Boolean(
    me?.roleNames.includes("Super Admin") || me?.roleNames.includes("Manager"),
  );

  const setting = useQuery({
    // Own key under "floor-settings", so saving the settings card refreshes the floor too.
    queryKey: ["floor-settings", "floor-page"],
    queryFn: async () => ({ value: (await fetchPosSettings()).floor_tables }),
    enabled: canView,
  });
  const config = floorConfig(setting.data?.value);
  const space = Boolean(config.space);

  const sessions = useQuery({
    queryKey: ["table-sessions", currentBranchId],
    queryFn: async () => {
      const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const { data, error } = await sessionsTable()
        .select("id, table_label, status, guests, lines, rounds, opened_at, closed_at, order_id")
        .eq("branch_id", currentBranchId!)
        .or(`status.eq.open,closed_at.gte.${since}`)
        .order("opened_at");
      if (error) throw error;
      return (data ?? []) as unknown as TableSession[];
    },
    enabled: canView && Boolean(currentBranchId),
    refetchInterval: 8000,
  });

  const open = useMemo(
    () => (sessions.data ?? []).filter((s) => s.status === "open"),
    [sessions.data],
  );
  const leaving = useMemo(
    () => (sessions.data ?? []).filter((s) => s.status === "closed"),
    [sessions.data],
  );
  const labels = floorLabels(config, open);
  const byLabel = new Map(open.map((s) => [s.table_label, s]));
  const leavingByLabel = new Map(leaving.map((s) => [s.table_label, s]));

  // Guests only walk out of a table this screen saw occupied (not every old bill on first load).
  const seenOpen = useRef(new Set<string>());
  open.forEach((s) => seenOpen.current.add(s.id));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["table-sessions"] });

  const openTable = useMutation({
    mutationFn: async (label: string) => {
      const { error } = await sessionsTable().insert({
        branch_id: currentBranchId,
        company_id: me?.profile.company_id,
        table_label: label,
        guests: 2,
      } as never);
      // Someone else opened it a moment ago: just go and take the order.
      if (error && !String(error.message).includes("table_sessions_one_open")) throw error;
      return label;
    },
    onSuccess: (label) => {
      refresh();
      void navigate({ to: "/pos", search: { table: label } as never });
    },
    onError: (e) => toast.error(friendlyError(e, lang)),
  });

  const setGuests = useMutation({
    mutationFn: async ({ id, guests }: { id: string; guests: number }) => {
      const { error } = await sessionsTable()
        .update({ guests } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (e) => toast.error(friendlyError(e, lang)),
  });

  const cancelTable = useMutation({
    mutationFn: async (s: TableSession) => {
      const { error } = await sessionsTable()
        .update({ status: "cancelled" } as never)
        .eq("id", s.id);
      if (error) throw error;
    },
    onSuccess: () => {
      refresh();
      toast.success(ar ? "اتقفلت الترابيزة من غير فاتورة." : "Table closed without a bill.");
    },
    onError: (e) => toast.error(friendlyError(e, lang)),
  });

  if (!canView)
    return (
      <NoPermission message={ar ? "مش مسموح لك تشوف الصالة." : "You cannot view the floor."} />
    );

  const busy = open.length;
  const openValue = open.reduce((s, t) => s + sessionTotal(t.lines ?? []), 0);

  return (
    <div className="space-y-4">
      <style>{FLOOR_GUEST_CSS}</style>
      {space && <style>{SPACE_FLOOR_CSS}</style>}
      <PageHeader
        title={ar ? "الصالة" : "Floor"}
        description={
          ar
            ? `${busy} ترابيزة مشغولة من ${labels.length} · مفتوح ${formatMoney(openValue, "EGP", lang)}`
            : `${busy} of ${labels.length} tables busy · open ${formatMoney(openValue, "EGP", lang)}`
        }
        icon={Armchair}
        action={
          <div className="flex flex-wrap gap-2">
            {canOrder && (
              <Button
                icon={Plus}
                onClick={() => openTable.mutate(nextExtraLabel(config, labels))}
                disabled={openTable.isPending}
              >
                {ar ? "ترابيزة زيادة" : "Extra table"}
              </Button>
            )}
            {canConfigure && (
              <Button
                variant="outline"
                icon={Settings2}
                onClick={() => void navigate({ to: "/settings" })}
              >
                {ar ? "إعداد الترابيزات" : "Table setup"}
              </Button>
            )}
          </div>
        }
      />

      <div
        className={
          space
            ? "space-scene p-4 sm:p-6"
            : "rounded-3xl border bg-gradient-to-b from-amber-950/90 via-stone-900 to-stone-950 p-4 shadow-inner sm:p-6"
        }
      >
        {space && <SpaceBackdrop />}
        <div className={space ? "space-deck" : undefined}>
          <div
            className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 ${space ? "space-deck-grid" : ""}`}
          >
            {labels.map((label) => {
              const s = byLabel.get(label);
              const gone = !s ? leavingByLabel.get(label) : undefined;
              const showLeaving = gone && seenOpen.current.has(gone.id);
              const lines = s?.lines ?? [];
              const total = sessionTotal(lines);
              const minutes = s ? minutesSince(s.opened_at, now) : 0;
              return (
                <div
                  key={label}
                  className={`relative flex min-h-[188px] flex-col rounded-2xl border p-3 text-stone-100 transition ${
                    s
                      ? "border-amber-400/60 bg-amber-900/40 shadow-[0_0_24px_-6px_rgba(251,191,36,0.55)]"
                      : "border-stone-700 bg-stone-800/60"
                  } ${space ? `space-table ${s ? "space-table-busy" : ""}` : ""}`}
                  style={
                    space
                      ? { animationDelay: `${(label.length * 7 + label.charCodeAt(0)) % 6}s` }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-xs text-stone-400">{ar ? "ترابيزة" : "Table"}</span>
                      <span
                        className={`max-w-[9rem] truncate text-2xl font-black text-amber-200 ${space ? "space-label" : ""}`}
                      >
                        {label}
                      </span>
                    </span>
                    {s && (
                      <span
                        className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${minutes >= 90 ? "bg-red-600/80" : "bg-stone-900/70"}`}
                      >
                        <Clock className="h-3 w-3" />
                        {minutes} {ar ? "د" : "m"}
                      </span>
                    )}
                  </div>

                  {/* the table and its guests */}
                  <div className="relative mx-auto my-2 flex h-[70px] w-full items-end justify-center">
                    {/* the table top carries its name, in front of the guests sitting at it */}
                    <div
                      className={`absolute bottom-0 z-20 flex h-7 w-28 items-center justify-center rounded-[50%] bg-gradient-to-b from-amber-600 to-amber-900 shadow-lg ${space ? (s ? "space-pad space-pad-busy" : "space-pad") : ""}`}
                    >
                      <span className="max-w-[6rem] truncate text-sm font-black tracking-wide text-amber-50 drop-shadow">
                        {label}
                      </span>
                    </div>
                    <div
                      className={`relative z-10 flex -space-x-2 rtl:space-x-reverse ${space ? "mb-4" : ""}`}
                    >
                      {s &&
                        castFor(s.id, s.guests, CAST.length).map((c, i) => (
                          <FloorGuest
                            key={`${s.id}-${i}`}
                            index={c}
                            state="in"
                            delay={i * 180}
                            space={space}
                          />
                        ))}
                      {showLeaving &&
                        castFor(gone.id, gone.guests, CAST.length).map((c, i) => (
                          <FloorGuest
                            key={`${gone.id}-${i}`}
                            index={c}
                            state="out"
                            delay={i * 150}
                            space={space}
                          />
                        ))}
                    </div>
                  </div>

                  {s ? (
                    <>
                      <div className="flex items-center justify-between text-xs text-stone-300">
                        <span>
                          {sessionItemCount(lines)} {ar ? "صنف" : "items"}
                          {s.rounds > 0 ? ` · ${s.rounds} ${ar ? "طلب" : "rounds"}` : ""}
                        </span>
                        <span className="font-bold text-amber-300">
                          {formatMoney(total, "EGP", lang)}
                        </span>
                      </div>
                      {canOrder && (
                        <div className="mt-1 flex items-center justify-center gap-1 text-xs">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-stone-200"
                            aria-label={ar ? "فرد أقل" : "One guest fewer"}
                            disabled={s.guests <= 1}
                            onClick={() => setGuests.mutate({ id: s.id, guests: s.guests - 1 })}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span>
                            {s.guests} {ar ? "أفراد" : "guests"}
                          </span>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-stone-200"
                            aria-label={ar ? "فرد زيادة" : "One more guest"}
                            disabled={s.guests >= 20}
                            onClick={() => setGuests.mutate({ id: s.id, guests: s.guests + 1 })}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {canOrder && (
                        <div className="mt-auto grid grid-cols-2 gap-1.5 pt-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={UtensilsCrossed}
                            onClick={() =>
                              void navigate({ to: "/pos", search: { table: label } as never })
                            }
                          >
                            {ar ? "طلب" : "Order"}
                          </Button>
                          <Button
                            size="sm"
                            icon={Receipt}
                            disabled={lines.length === 0}
                            onClick={() =>
                              void navigate({
                                to: "/pos",
                                search: { table: label, checkout: 1 } as never,
                              })
                            }
                          >
                            {ar ? "الحساب" : "Bill"}
                          </Button>
                          {lines.length === 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="col-span-2 h-7 text-xs text-stone-300"
                              onClick={() => cancelTable.mutate(s)}
                            >
                              {ar ? "قفل الترابيزة (مطلبوش)" : "Close (no order)"}
                            </Button>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    canOrder && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-auto border-stone-600 bg-transparent text-stone-100 hover:bg-stone-700"
                        onClick={() => openTable.mutate(label)}
                        disabled={openTable.isPending}
                      >
                        {ar ? "افتح الترابيزة" : "Seat guests"}
                      </Button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
