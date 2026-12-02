import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Boxes, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";

import { KpiCard } from "@/components/shared/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addDays,
  businessToday,
  daysBetween,
  monthBounds,
  previousMonth,
} from "@/core/finance/business-dates";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { RangePnl } from "@/modules/finance/finance-queries";

type Stock = {
  value: number;
  bar_value: number;
  items_total: number;
  items_in_stock: number;
  items_out: number;
  items_negative: number;
  items_low: number;
  items_no_cost: number;
  top: Array<{ name: string; unit: string | null; qty: number; value: number }>;
};
type Story = {
  orders: number;
  cancelled: number;
  avg_bill: number;
  customers: number;
  top_products: Array<{ name: string; qty: number; revenue: number }>;
  payments: Array<{ method: string; amount: number }>;
  busiest_hours: Array<{ hour: number; orders: number }>;
  by_day: Array<{ day: string; orders: number; sales: number }>;
  expenses_by_category?: Array<{ name: string; amount: number }>;
};
export type HomeSummaryData = {
  from: string;
  to: string;
  as_of: string;
  can_profit: boolean;
  can_stock: boolean;
  can_sales: boolean;
  pnl: RangePnl | null;
  salaries_accrued: number | null;
  net_full: number | null;
  stock: Stock | null;
  story: Story | null;
  /** True while the database update for this card has not been run yet. */
  pending_sql?: boolean;
};

export type PeriodKey = "today" | "week" | "month" | "lastMonth" | "custom";

/** Café week starts on Saturday (Egypt). */
export function periodRange(key: Exclude<PeriodKey, "custom">): { from: string; to: string } {
  const today = businessToday();
  if (key === "today") return { from: today, to: today };
  if (key === "week") {
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday … 6 = Saturday
    return { from: addDays(today, -((dow + 1) % 7)), to: today };
  }
  if (key === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  const { start, end } = previousMonth();
  return { from: start, to: end };
}

const TENDER_AR: Record<string, string> = {
  cash: "كاش",
  instapay: "إنستاباي",
  wallet: "محفظة",
  visa: "فيزا",
  card: "فيزا",
  partner_tab: "على حساب شريك",
  points: "نقاط",
};

async function loadSummary(from: string, to: string): Promise<HomeSummaryData> {
  const { data, error } = await supabase.rpc(
    "home_summary" as never,
    { _from: from, _to: to } as never,
  );
  if (!error) return data as unknown as HomeSummaryData;
  // Until the database update is pasted, still show the P&L everyone already uses.
  const missing = error.code === "PGRST202" || /home_summary/.test(error.message ?? "");
  if (!missing) throw error;
  const pnl = await supabase.rpc("range_pnl", { _from: from, _to: to });
  return {
    from,
    to,
    as_of: new Date().toISOString(),
    can_profit: !pnl.error,
    can_stock: false,
    can_sales: false,
    pnl: pnl.error ? null : (pnl.data as unknown as RangePnl),
    salaries_accrued: null,
    net_full: pnl.error ? null : Number((pnl.data as unknown as RangePnl).net_profit),
    stock: null,
    story: null,
    pending_sql: true,
  };
}

/**
 * The first thing the owner sees: did we make or lose money in the chosen period
 * (every cost counted, unpaid salaries included), what stock is on hand and what it
 * is worth, and how the café did. Refreshes by itself every 30 seconds.
 */
export function HomeSummary() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { me } = useAuth();
  const currency = me?.company?.currency ?? "EGP";
  const money = (v: number | null | undefined) => formatMoney(Number(v ?? 0), currency, lang);

  const [period, setPeriod] = useState<PeriodKey>("today");
  const [custom, setCustom] = useState(() => periodRange("month"));
  const range = period === "custom" ? custom : periodRange(period);
  const validRange = Boolean(range.from && range.to) && range.from <= range.to;

  const q = useQuery({
    queryKey: ["home-summary", range.from, range.to],
    enabled: validRange,
    queryFn: () => loadSummary(range.from, range.to),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    placeholderData: (prev) => prev,
  });
  const d = q.data;
  const p = d?.pnl;

  const chips: Array<{ key: PeriodKey; label: string }> = [
    { key: "today", label: ar ? "النهارده" : "Today" },
    { key: "week", label: ar ? "الأسبوع ده" : "This week" },
    { key: "month", label: ar ? "الشهر ده" : "This month" },
    { key: "lastMonth", label: ar ? "الشهر اللي فات" : "Last month" },
    { key: "custom", label: ar ? "فترة أحددها" : "Pick dates" },
  ];

  const row = (
    label: string,
    value: string,
    opts?: { strong?: boolean; minus?: boolean; hint?: string | undefined },
  ) => (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2 text-sm last:border-0">
      <span className="min-w-0 text-muted-foreground">
        {label}
        {opts?.hint && <span className="block text-xs opacity-80">{opts.hint}</span>}
      </span>
      <span
        className={cn(
          "shrink-0 tabular-nums",
          opts?.strong && "font-bold",
          opts?.minus && "text-destructive",
        )}
      >
        {value}
      </span>
    </div>
  );

  const goodsCost = p ? Number(p.cogs) + Number(p.waste_cost) + Number(p.stocktake_shortage) : 0;
  const salaries = p ? Number(p.payroll_total) + Number(d?.salaries_accrued ?? 0) : 0;
  const drawer = p ? Number(p.cash_shortage) - Number(p.cash_over) : 0;
  const allCosts = p ? goodsCost + Number(p.expenses_total) + salaries + drawer : 0;
  const net = d?.net_full ?? null;
  const won = net !== null && net >= 0;
  const story = d?.story;
  const rangeText =
    range.from === range.to
      ? new Date(`${range.from}T12:00:00Z`).toLocaleDateString(ar ? "ar-EG" : "en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          timeZone: "UTC",
        })
      : `${range.from} → ${range.to} (${daysBetween(range.from, range.to)} ${ar ? "يوم" : "days"})`;

  return (
    <section className="space-y-4" aria-label={ar ? "الملخص" : "Summary"}>
      <div className="flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <Button
            key={c.key}
            size="sm"
            variant={period === c.key ? "default" : "outline"}
            className="rounded-full"
            onClick={() => setPeriod(c.key)}
          >
            {c.label}
          </Button>
        ))}
        <span className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <RefreshCw className={cn("size-3.5", q.isFetching && "animate-spin")} />
          {d ? `${ar ? "آخر تحديث" : "Updated"} ${formatDateTime(d.as_of, lang)}` : ""}
          {ar ? " · بيتحدّث لوحده" : " · live"}
        </span>
      </div>

      {period === "custom" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {ar ? "من" : "From"}
            <Input
              type="date"
              value={custom.from}
              max={custom.to}
              onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
              className="h-9 w-40"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {ar ? "لحد" : "To"}
            <Input
              type="date"
              value={custom.to}
              min={custom.from}
              onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
              className="h-9 w-40"
            />
          </label>
          <div className="flex gap-1">
            {[7, 30, 90].map((n) => (
              <Button
                key={n}
                size="sm"
                variant="ghost"
                onClick={() =>
                  setCustom({ from: addDays(businessToday(), -(n - 1)), to: businessToday() })
                }
              >
                {ar ? `آخر ${n} يوم` : `Last ${n} days`}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const b = monthBounds(businessToday().slice(0, 7));
                setCustom({ from: b.start, to: b.end });
              }}
            >
              {ar ? "الشهر كله" : "Whole month"}
            </Button>
          </div>
          {!validRange && (
            <p className="text-xs text-destructive">
              {ar ? "تاريخ البداية لازم يكون قبل النهاية" : "Start must be before end"}
            </p>
          )}
        </div>
      )}

      <p className="text-sm font-medium">{rangeText}</p>

      {q.isError && (
        <p className="text-sm text-destructive">
          {ar ? "معرفناش نجيب الأرقام، جرّب تاني." : "Could not load the numbers."}
        </p>
      )}

      {/* The answer: made or lost money, with every cost counted. */}
      {(!d || d.can_profit) && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Card
            className={cn(
              "rounded-2xl border-2 shadow-sm",
              net === null ? "" : won ? "border-success/40" : "border-destructive/40",
            )}
          >
            <CardContent className="space-y-3 p-5 sm:p-6">
              {net === null ? (
                <Skeleton className="h-16 w-56" />
              ) : (
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      "flex size-12 shrink-0 items-center justify-center rounded-full",
                      won ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive",
                    )}
                  >
                    {won ? <TrendingUp className="size-6" /> : <TrendingDown className="size-6" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">
                      {won ? (ar ? "كسبت" : "You made") : ar ? "خسرت" : "You lost"}
                    </p>
                    <p
                      className={cn(
                        "font-display text-3xl font-bold tabular-nums sm:text-4xl",
                        won ? "text-success" : "text-destructive",
                      )}
                    >
                      {money(Math.abs(net))}
                    </p>
                  </div>
                </div>
              )}
              {p && (
                <div>
                  {row(
                    ar ? "المبيعات (بعد الخصومات والمرتجعات)" : "Sales (after discounts & refunds)",
                    money(p.revenue),
                    { hint: `${p.orders_count} ${ar ? "فاتورة" : "invoices"}` },
                  )}
                  {row(
                    ar
                      ? "− تكلفة البضاعة اللي اتباعت + الهالك + عجز الجرد"
                      : "− Cost of goods sold, waste & stocktake loss",
                    money(goodsCost),
                    { minus: true },
                  )}
                  {row(ar ? "− المصروفات" : "− Expenses", money(p.expenses_total), { minus: true })}
                  {row(ar ? "− المرتبات" : "− Salaries", money(salaries), {
                    minus: true,
                    hint:
                      d?.salaries_accrued != null
                        ? ar
                          ? `اتصرف ${money(p.payroll_total)} + مستحق لسه متصرفش ${money(d.salaries_accrued)}`
                          : `paid ${money(p.payroll_total)} + owed, not yet paid ${money(d.salaries_accrued)}`
                        : undefined,
                  })}
                  {drawer !== 0 &&
                    row(
                      drawer > 0
                        ? ar
                          ? "− عجز الدرج"
                          : "− Drawer shortage"
                        : ar
                          ? "+ زيادة الدرج"
                          : "+ Drawer over",
                      money(Math.abs(drawer)),
                      { minus: drawer > 0 },
                    )}
                  {row(
                    won
                      ? ar
                        ? "= صافي المكسب"
                        : "= Net profit"
                      : ar
                        ? "= صافي الخسارة"
                        : "= Net loss",
                    money(net),
                    { strong: true },
                  )}
                </div>
              )}
              {p && Number(p.expenses_pending_count) > 0 && (
                <Link
                  to="/expenses"
                  className="block rounded-lg bg-accent/10 p-2.5 text-xs text-accent-foreground hover:bg-accent/20"
                >
                  {ar
                    ? `⚠ فيه ${p.expenses_pending_count} مصروف مستني موافقة بـ ${money(p.expenses_pending)} ومش محسوب لسه. وافق عليه عشان يدخل الحساب.`
                    : `⚠ ${p.expenses_pending_count} expenses (${money(p.expenses_pending)}) await approval and are not counted yet.`}
                </Link>
              )}
              {d?.pending_sql && (
                <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">
                  {ar
                    ? "المرتبات المستحقة وقيمة المخزون هيظهروا بعد تشغيل تحديث قاعدة البيانات (home-summary.sql)."
                    : "Owed salaries and stock value appear once the database update (home-summary.sql) is run."}
                </p>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3">
            <KpiCard
              label={ar ? "المبيعات" : "Sales"}
              value={p ? money(p.revenue) : ""}
              loading={!p}
              hint={
                story
                  ? `${story.orders} ${ar ? "فاتورة" : "invoices"} · ${ar ? "متوسط الفاتورة" : "avg"} ${money(story.avg_bill)}`
                  : undefined
              }
              formula={
                ar
                  ? "إجمالي الفواتير − الخصومات والعروض والنقاط − المرتجعات."
                  : "Invoices − discounts, offers, points − refunds."
              }
            />
            <KpiCard
              label={ar ? "كل التكاليف" : "All costs"}
              value={p ? money(allCosts) : ""}
              loading={!p}
              tone="bad"
              hint={
                p && Number(p.revenue) > 0
                  ? `${Math.round((allCosts / Number(p.revenue)) * 100)}% ${ar ? "من المبيعات" : "of sales"}`
                  : undefined
              }
              formula={
                ar
                  ? "تكلفة البضاعة + الهالك + عجز الجرد + المصروفات + المرتبات (المصروفة والمستحقة) + عجز الدرج."
                  : "Goods + waste + stocktake loss + expenses + salaries (paid & owed) + drawer shortage."
              }
            />
            <KpiCard
              label={ar ? "مكسب البضاعة" : "Gross profit"}
              value={p ? money(p.gross_profit) : ""}
              loading={!p}
              tone={p && Number(p.gross_profit) < 0 ? "bad" : "good"}
              hint={
                p && Number(p.revenue) > 0
                  ? `${Math.round((Number(p.gross_profit) / Number(p.revenue)) * 100)}% ${ar ? "هامش" : "margin"}`
                  : undefined
              }
              formula={
                ar
                  ? "المبيعات − تكلفة البضاعة اللي اتباعت − الهالك − عجز الجرد (قبل المصروفات والمرتبات)."
                  : "Sales − cost of goods − waste − stocktake loss (before expenses and salaries)."
              }
            />
            <KpiCard
              label={ar ? "البضاعة اللي عندي" : "Stock on hand"}
              icon={<Boxes />}
              value={d?.stock ? money(d.stock.value) : d?.pending_sql ? "—" : ""}
              loading={!d}
              hint={
                d?.stock
                  ? `${d.stock.items_in_stock} ${ar ? "صنف موجود" : "items in stock"}`
                  : undefined
              }
              formula={
                ar
                  ? "كل خامة: الكمية الموجودة × متوسط تكلفتها. ده رصيد دلوقتي مش مرتبط بالفترة."
                  : "Each item: quantity on hand × average cost. Current, not tied to the period."
              }
            />
          </div>
        </div>
      )}

      {/* Stock: what do I have and what is it worth (always "now"). */}
      {d?.stock && (
        <Card className="rounded-2xl shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <CardTitle className="text-base">
                {ar ? "البضاعة اللي عندي دلوقتي" : "Stock on hand now"}
              </CardTitle>
              <span className="font-display text-lg font-bold tabular-nums">
                {money(d.stock.value)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {ar
                ? `${d.stock.items_in_stock} صنف موجود من ${d.stock.items_total} · منهم في البار ${money(d.stock.bar_value)}`
                : `${d.stock.items_in_stock} of ${d.stock.items_total} items in stock · bar share ${money(d.stock.bar_value)}`}
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              {d.stock.items_low > 0 && (
                <Link
                  to="/inventory"
                  search={{ tab: "stock" }}
                  className="rounded-full bg-accent/15 px-3 py-1 hover:bg-accent/25"
                >
                  {ar ? `${d.stock.items_low} صنف قرب يخلص` : `${d.stock.items_low} low`}
                </Link>
              )}
              {d.stock.items_out > 0 && (
                <Link
                  to="/inventory"
                  search={{ tab: "stock" }}
                  className="rounded-full bg-muted px-3 py-1 hover:bg-muted/70"
                >
                  {ar
                    ? `${d.stock.items_out} صنف خلصان أو مش متسجل`
                    : `${d.stock.items_out} out / not entered`}
                </Link>
              )}
              {d.stock.items_negative > 0 && (
                <span className="rounded-full bg-destructive/15 px-3 py-1 text-destructive">
                  {ar
                    ? `${d.stock.items_negative} صنف بالسالب (اتباع أكتر من المسجل)`
                    : `${d.stock.items_negative} negative`}
                </span>
              )}
              {d.stock.items_no_cost > 0 && (
                <span className="rounded-full bg-destructive/15 px-3 py-1 text-destructive">
                  {ar
                    ? `${d.stock.items_no_cost} صنف من غير تكلفة`
                    : `${d.stock.items_no_cost} without cost`}
                </span>
              )}
            </div>
            {d.stock.top.length > 0 ? (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {ar ? "أغلى حاجات في المخزن" : "Highest-value items"}
                </p>
                {d.stock.top.map((t) =>
                  row(t.name, money(t.value), { hint: `${t.qty} ${t.unit ?? ""}` }),
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {ar
                  ? "مفيش بضاعة متسجلة لسه. سجّل رصيد أول المدة من صفحة المخزون."
                  : "No stock recorded yet. Enter opening stock in Inventory."}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* How the café did in the chosen period. */}
      {story && (
        <Card className="rounded-2xl shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {ar ? "الدنيا كانت عاملة إيه في الفترة دي" : "How the café did"}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 md:grid-cols-2">
            <div>
              {row(ar ? "عدد الفواتير" : "Invoices", String(story.orders))}
              {row(ar ? "متوسط الفاتورة" : "Average bill", money(story.avg_bill))}
              {row(ar ? "عملاء مسجلين اشتروا" : "Registered customers", String(story.customers))}
              {story.cancelled > 0 &&
                row(ar ? "فواتير اتلغت" : "Cancelled", String(story.cancelled))}
              {story.busiest_hours.length > 0 &&
                row(
                  ar ? "أكتر ساعات زحمة" : "Busiest hours",
                  story.busiest_hours.map((h) => `${h.hour}:00`).join(" · "),
                )}
              {story.payments.length > 0 &&
                row(
                  ar ? "طرق الدفع" : "Payments",
                  story.payments
                    .map(
                      (x) =>
                        `${ar ? (TENDER_AR[x.method] ?? x.method) : x.method} ${money(x.amount)}`,
                    )
                    .join(" · "),
                )}
            </div>
            <div className="space-y-4">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {ar ? "الأكتر مبيعًا" : "Best sellers"}
                </p>
                {story.top_products.length ? (
                  story.top_products.map((t) => row(t.name, `${t.qty} × · ${money(t.revenue)}`))
                ) : (
                  <p className="text-sm text-muted-foreground">{ar ? "مفيش مبيعات" : "No sales"}</p>
                )}
              </div>
              {story.expenses_by_category && story.expenses_by_category.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {ar ? "المصروفات اتصرفت على إيه" : "Expenses by category"}
                  </p>
                  {story.expenses_by_category.map((e) => row(e.name, money(e.amount)))}
                </div>
              )}
            </div>
            {story.by_day.length > 1 && (
              <div className="md:col-span-2">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  {ar ? "المبيعات يوم بيوم" : "Sales by day"}
                </p>
                <div
                  className="flex h-32 items-end gap-1"
                  role="img"
                  aria-label={ar ? "المبيعات يوم بيوم" : "Daily sales"}
                >
                  {story.by_day.map((x) => {
                    const max = Math.max(1, ...story.by_day.map((y) => Number(y.sales)));
                    return (
                      <div
                        key={x.day}
                        className="flex min-w-0 flex-1 flex-col items-center gap-1"
                        title={`${x.day}: ${money(x.sales)} · ${x.orders}`}
                      >
                        <div
                          className="w-full rounded-t bg-primary/80"
                          style={{
                            height: `${Math.max(3, Math.round((Number(x.sales) / max) * 110))}px`,
                          }}
                        />
                        <span className="truncate text-[10px] text-muted-foreground">
                          {x.day.slice(8)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
