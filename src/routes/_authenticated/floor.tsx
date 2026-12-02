import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Armchair,
  CheckCircle2,
  Clock,
  Minus,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Settings2,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { FloorHall, type HallTable } from "@/components/floor/FloorHall";
import { CAST, FLOOR_GUEST_CSS } from "@/components/floor/FloorGuest";
import { NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  applyLineEdits,
  floorConfig,
  castFor,
  floorLabels,
  minutesSince,
  nextExtraLabel,
  sessionItemCount,
  sessionTotal,
  tableStage,
  type SessionLine,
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

  const sessions = useQuery({
    queryKey: ["table-sessions", currentBranchId],
    queryFn: async () => {
      const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const { data, error } = await sessionsTable()
        .select(
          "id, table_label, status, guests, lines, rounds, opened_at, closed_at, order_id, updated_at",
        )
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
  // The table whose bill is showing (tap a busy table in the hall).
  const [billLabel, setBillLabel] = useState<string | null>(null);
  const bill = billLabel ? byLabel.get(billLabel) : undefined;
  // Editing the bill: a copy of its lines the cashier changes, saved in one go.
  const [draft, setDraft] = useState<SessionLine[] | null>(null);
  // Lowering or removing what a table ordered is a cancellation, so it needs that permission.
  const canReduce = can("pos.cancel_order");
  const closeBill = () => {
    setBillLabel(null);
    setDraft(null);
  };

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

  const saveEdits = useMutation({
    mutationFn: async ({ s, edited }: { s: TableSession; edited: SessionLine[] }) => {
      // Re-read first: the bar may have marked a round delivered, or a new round came in.
      const { data, error: readError } = await sessionsTable()
        .select("lines")
        .eq("id", s.id)
        .maybeSingle();
      if (readError) throw readError;
      const fresh = ((data as { lines?: SessionLine[] } | null)?.lines ?? []) as SessionLine[];
      const { error } = await sessionsTable()
        .update({ lines: applyLineEdits(fresh, s.lines ?? [], edited) } as never)
        .eq("id", s.id);
      if (error) throw error;
    },
    onSuccess: () => {
      setDraft(null);
      refresh();
      toast.success(ar ? "اتعدّلت الفاتورة ✓" : "Bill updated ✓");
    },
    onError: (e) => toast.error(friendlyError(e, lang)),
  });
  const changeQty = (key: string, delta: number) =>
    setDraft((d) =>
      (d ?? []).map((l) =>
        l.key === key ? { ...l, quantity: Math.max(0, l.quantity + delta) } : l,
      ),
    );

  if (!canView)
    return (
      <NoPermission message={ar ? "مش مسموح لك تشوف الصالة." : "You cannot view the floor."} />
    );

  const hallTables: HallTable[] = labels.map((label) => {
    const s = byLabel.get(label);
    const gone = !s ? leavingByLabel.get(label) : undefined;
    const showLeaving = Boolean(gone && seenOpen.current.has(gone.id));
    return {
      label,
      id: s?.id ?? null,
      seated: s ? castFor(s.id, s.guests, CAST.length) : [],
      leaving: gone && showLeaving ? castFor(gone.id, gone.guests, CAST.length) : [],
      leavingId: gone?.id ?? null,
      total:
        s && (s.lines ?? []).length > 0
          ? formatMoney(sessionTotal(s.lines ?? []), "EGP", lang)
          : null,
      minutes: s ? minutesSince(s.opened_at, now) : null,
      stage: s ? tableStage(s) : null,
      round: s?.rounds ?? 0,
    };
  });

  const busy = open.length;
  const openValue = open.reduce((s, t) => s + sessionTotal(t.lines ?? []), 0);

  return (
    <div className="space-y-4">
      <style>{FLOOR_GUEST_CSS}</style>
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

      {/* the whole café as one hall: tap a table to seat guests or to add to their order */}
      <FloorHall
        ar={ar}
        canTap={canOrder && !openTable.isPending}
        tables={hallTables}
        onTap={(t) => (t.id ? setBillLabel(t.label) : openTable.mutate(t.label))}
        onQuickPay={(t) =>
          void navigate({ to: "/pos", search: { table: t.label, checkout: 1 } as never })
        }
      />

      {/* tap a busy table: its bill, with order more / close and take payment right there */}
      <Dialog open={Boolean(bill)} onOpenChange={(o) => !o && closeBill()}>
        {bill && (
          <DialogContent className="max-w-md" dir={ar ? "rtl" : "ltr"}>
            <DialogHeader>
              <DialogTitle className="flex items-baseline justify-between gap-2">
                <span>
                  {ar ? "فاتورة ترابيزة" : "Table"} {bill.table_label}
                </span>
                <span className="text-sm font-normal text-muted-foreground">
                  {bill.guests} {ar ? "أفراد" : "guests"} · {minutesSince(bill.opened_at, now)}{" "}
                  {ar ? "د" : "min"}
                </span>
              </DialogTitle>
              <DialogDescription>
                {ar
                  ? "ده كل اللي طلبوه لحد دلوقتي. تقدر تزوّد طلب أو تقفل الحساب وتقبض."
                  : "Everything ordered so far. Add more, or close and take payment."}
              </DialogDescription>
            </DialogHeader>
            {(draft ?? bill.lines ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                {ar ? "لسه مطلبوش حاجة." : "Nothing ordered yet."}
              </p>
            ) : (
              <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-xl border">
                {(draft ?? bill.lines ?? []).map((l) => {
                  return (
                    <li
                      key={l.key}
                      className={`flex items-start gap-3 px-3 py-2 text-sm ${draft && l.quantity === 0 ? "opacity-40 line-through" : ""}`}
                    >
                      {draft ? (
                        <span className="flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            aria-label={ar ? "واحد أقل" : "One fewer"}
                            disabled={!canReduce || l.quantity === 0}
                            onClick={() => changeQty(l.key, -1)}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <b className="min-w-6 text-center text-amber-700">{l.quantity}</b>
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            aria-label={ar ? "واحد زيادة" : "One more"}
                            disabled={l.quantity >= 99}
                            onClick={() => changeQty(l.key, 1)}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </span>
                      ) : (
                        <b className="min-w-7 text-amber-700">{l.quantity}×</b>
                      )}
                      <span className="flex-1">
                        {l.product_name}
                        {l.size_name ? ` (${l.size_name})` : ""}
                        {l.modifiers.length > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            + {l.modifiers.map((m) => m.name).join("، ")}
                          </span>
                        )}
                        <span
                          className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${l.served ? "text-emerald-600" : "text-amber-600"}`}
                        >
                          {l.served ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {l.served ? (ar ? "اتسلّم" : "served") : ar ? "بيتحضّر" : "preparing"}
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatMoney(sessionTotal([l]), "EGP", lang)}
                      </span>
                      {draft && canReduce && l.quantity > 0 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-red-600"
                          aria-label={ar ? "شيل الصنف" : "Remove item"}
                          onClick={() => changeQty(l.key, -l.quantity)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {draft && !canReduce && (
              <p className="text-xs text-muted-foreground">
                {ar
                  ? 'تقليل أو شيل صنف محتاج صلاحية "إلغاء الأوردرات"؛ تقدر تزوّد الكمية بس.'
                  : 'Lowering or removing items needs the "Cancel orders" permission; you can only add.'}
              </p>
            )}
            <div className="flex items-center justify-between rounded-xl bg-amber-50 px-4 py-3 text-lg font-black text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{ar ? "الإجمالي" : "Total"}</span>
              <span className="tabular-nums">
                {formatMoney(sessionTotal(draft ?? bill.lines ?? []), "EGP", lang)}
              </span>
            </div>
            {canOrder && draft && (
              <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:space-x-0">
                <Button variant="outline" size="lg" onClick={() => setDraft(null)}>
                  {ar ? "إلغاء" : "Cancel"}
                </Button>
                <Button
                  size="lg"
                  icon={CheckCircle2}
                  disabled={saveEdits.isPending}
                  onClick={() => saveEdits.mutate({ s: bill, edited: draft })}
                >
                  {ar ? "احفظ التعديل" : "Save changes"}
                </Button>
              </DialogFooter>
            )}
            {canOrder && !draft && (
              <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:space-x-0">
                {(bill.lines ?? []).length > 0 && (
                  <Button
                    variant="outline"
                    size="lg"
                    icon={Pencil}
                    className="col-span-2"
                    onClick={() => setDraft(bill.lines ?? [])}
                  >
                    {ar ? "تعديل الفاتورة" : "Edit bill"}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="lg"
                  icon={UtensilsCrossed}
                  onClick={() =>
                    void navigate({ to: "/pos", search: { table: bill.table_label } as never })
                  }
                >
                  {ar ? "زوّد طلب" : "Add to order"}
                </Button>
                {(bill.lines ?? []).length > 0 ? (
                  <Button
                    size="lg"
                    icon={Wallet}
                    className="bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() =>
                      void navigate({
                        to: "/pos",
                        search: { table: bill.table_label, checkout: 1 } as never,
                      })
                    }
                  >
                    {ar ? "اقفل الحساب واقبض" : "Close & take payment"}
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    variant="outline"
                    onClick={() => {
                      cancelTable.mutate(bill);
                      closeBill();
                    }}
                  >
                    {ar ? "قفل الترابيزة (مطلبوش)" : "Close (no order)"}
                  </Button>
                )}
              </DialogFooter>
            )}
          </DialogContent>
        )}
      </Dialog>

      {/* the open tables' controls: bill, guests, close */}
      {open.length > 0 && (
        <div className="rounded-3xl border bg-gradient-to-b from-amber-950/90 via-stone-900 to-stone-950 p-4 shadow-inner sm:p-6">
          <h2 className="mb-3 text-sm font-bold text-amber-200">
            {ar ? "الترابيزات المفتوحة" : "Open tables"}
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {labels
              .filter((label) => byLabel.has(label))
              .map((label) => {
                const s = byLabel.get(label);
                const lines = s?.lines ?? [];
                const total = sessionTotal(lines);
                const minutes = s ? minutesSince(s.opened_at, now) : 0;
                return (
                  <div
                    key={label}
                    className={`relative flex min-h-[120px] flex-col rounded-2xl border p-3 text-stone-100 transition ${
                      s
                        ? "border-amber-400/60 bg-amber-900/40 shadow-[0_0_24px_-6px_rgba(251,191,36,0.55)]"
                        : "border-stone-700 bg-stone-800/60"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-baseline gap-1.5">
                        <span className="text-xs text-stone-400">{ar ? "ترابيزة" : "Table"}</span>
                        <span className="max-w-[9rem] truncate text-2xl font-black text-amber-200">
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
      )}
    </div>
  );
}
