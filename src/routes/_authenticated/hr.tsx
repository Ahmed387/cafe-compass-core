import { ManagerPercentPayLines } from "@/modules/finance/ManagerPercentPayLines";
import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UsersPage } from "@/modules/governance/UsersPage";
import { AttendancePage } from "@/modules/governance/AttendancePage";
import { UserCog, Wallet as WalletIcon, Clock } from "lucide-react";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatMoney, friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { jobTitleLabel } from "@/lib/job-titles";
import { EmployeeDrawer, JOB_TITLES, type HrRow } from "@/components/hr/EmployeeDrawer";
import { PaySalaryDialog, type IssuedSalary } from "@/components/hr/PaySalaryDialog";
import { useReasonPrompt } from "@/components/ReasonPrompt";
import { SalaryPnlMonthDialog, type SalaryLineForMonth } from "@/components/hr/SalaryPnlMonthDialog";
import { monthLabel, profitMonthOf } from "@/core/finance/salary-month";
import { matches, SmartFilterBar } from "@/modules/shell/SmartFilterBar";
import { KpiCard, KpiGrid } from "@/components/shared/KpiCard";
import { addDays, businessDayStartIso, businessMonth, monthBounds } from "@/core/finance/business-dates";

export const Route = createFileRoute("/_authenticated/hr")({
  head: () => ({
    meta: [
      { title: "Team & HR management — 20s Coffee" },
      {
        name: "description",
        content: "Employee files, hire dates, prorated salaries, hours, penalties, bonuses and net pay.",
      },
      { property: "og:title", content: "HR & payroll — 20s Coffee" },
      {
        property: "og:description",
        content: "Monthly payroll with prorated salary, worked hours, penalties and bonuses.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s) => z.object({ tab: z.enum(["team", "attendance", "payroll"]).optional() }).parse(s),
  component: TeamHrPage,
});

function TeamHrPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { can } = useAuth();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const team = can("users.view");
  const pay = can("payroll.view");
  const first = team ? "team" : "payroll";
  const value = tab && (tab === "payroll" ? pay : team) ? tab : first;
  const trig = "gap-2 rounded-full px-4 data-[state=active]:shadow-sm";
  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title={ar ? "إدارة الفريق والموارد البشرية" : "Team & HR management"}
        description={ar ? "الحسابات والأدوار والحضور، والرواتب الثابتة ورواتب الإدارة وصرفها — في مكان واحد" : "Accounts, roles and attendance, plus salaries, manager pay and payouts — in one place"}
      />
      <Tabs value={value} onValueChange={(v) => navigate({ search: { tab: v as "team" }, replace: true })}>
        <TabsList className="h-auto flex-wrap gap-1 rounded-2xl bg-muted p-1">
          {team && <TabsTrigger value="team" className={trig}><UserCog className="size-4" />{ar ? "الفريق والصلاحيات" : "Team & access"}</TabsTrigger>}
          {team && <TabsTrigger value="attendance" className={trig}><Clock className="size-4" />{ar ? "الحضور والسلف" : "Attendance"}</TabsTrigger>}
          {pay && <TabsTrigger value="payroll" className={trig}><WalletIcon className="size-4" />{ar ? "الرواتب والمستحقات" : "Payroll & salaries"}</TabsTrigger>}
        </TabsList>
        {team && <TabsContent value="team" className="mt-4"><UsersPage /></TabsContent>}
        {team && <TabsContent value="attendance" className="mt-4"><AttendancePage /></TabsContent>}
        {pay && <TabsContent value="payroll" className="mt-4"><HrPage /></TabsContent>}
      </Tabs>
      {!team && !pay && <NoPermission message={ar ? "لا تملك صلاحية لهذه الصفحة" : "No access"} />}
    </div>
  );
}

type Row = HrRow;


function HrPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { can, me } = useAuth();
  const qc = useQueryClient();
  const currency = me?.company?.currency ?? "EGP";
  const canView = can("payroll.view");
  const manage = can("payroll.manage");
  const money = (v: number) => formatMoney(Number(v), currency, lang);

  const [month, setMonth] = useState(() => businessMonth());
  const { start, end } = monthBounds(month);

  const preview = useQuery({
    queryKey: ["hr-preview", start, end],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("hr_payroll_preview", {
        _period_start: start,
        _period_end: end,
      });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const rows = preview.data ?? [];
  const totals = useMemo(
    () =>
      rows.reduce(
        (a, r) => ({
          net: a.net + Number(r.net_pay),
          pen: a.pen + Number(r.penalties),
          bon: a.bon + Number(r.bonuses),
        }),
        { net: 0, pen: 0, bon: 0 },
      ),
    [rows],
  );

  const [selected, setSelected] = useState<Row | null>(null);
  const superAdmin = useQuery({ queryKey: ["is-super-admin"], queryFn: async () => Boolean((await supabase.rpc("is_super_admin")).data) });
  const [q, setQ] = useState("");
  const shownRows = rows.filter((r) => matches(q, r.employee_name, r.job_title));

  const pendingPenalties = useQuery({
    queryKey: ["hr-pending-penalties", start, end],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_penalties").select("amount, staff_id, created_at, user_profiles!staff_penalties_staff_id_fkey(display_name, first_name)")
        .eq("is_settled", false)
        .gte("created_at", businessDayStartIso(start))
        .lt("created_at", businessDayStartIso(addDays(end, 1)));
      if (error) throw error;
      return data ?? [];
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["hr-preview"] });

  const [paying, setPaying] = useState<Row | null>(null);
  const reason = useReasonPrompt();
  const cancelPay = useMutation({
    mutationFn: async (v: { id: string; reason: string }) => {
      const { data, error } = await supabase.rpc("cancel_salary_payment" as never, { _payment_id: v.id, _reason: v.reason } as never);
      if (error) throw error;
      return data as unknown as { money_back: number };
    },
    onSuccess: (d) => {
      toast.success(ar ? `اتلغى الصرف ورجع ${money(Number(d?.money_back ?? 0))} للخزنة.` : `Payment cancelled; ${money(Number(d?.money_back ?? 0))} back to the cash box.`);
      qc.invalidateQueries({ queryKey: ["salary-payments"] });
      refresh();
    },
    onError: (e) => toast.error(friendlyError(e, lang)),
  });
  const askCancelPay = async (r: Row) => {
    const line = issuedFor(r.user_id).find((x) => x.paid_at);
    if (!line) return;
    const why = await reason.ask({
      title: ar ? `إلغاء صرف مرتب ${r.employee_name}` : `Cancel ${r.employee_name}'s salary payment`,
      description: ar
        ? `هيرجع ${money(Number(line.net_amount))} للخزنة اللي اتصرف منها، والسلف والجزاءات اللي اتخصمت هترجع عليه تاني، والمرتب هيطلع من حساب الأرباح.`
        : `${money(Number(line.net_amount))} goes back to the cash box; deducted advances and penalties are owed again.`,
      minLength: 3,
      confirmLabel: ar ? "إلغاء الصرف" : "Cancel payment",
      destructive: true,
    });
    if (why) cancelPay.mutate({ id: line.id, reason: why });
  };
  const [movingMonth, setMovingMonth] = useState<SalaryLineForMonth | null>(null);

  // Salary lines already issued for this month (paid or not), to tell "paid" from "issued, unpaid".
  const issued = useQuery({
    queryKey: ["salary-payments", "month", start, end],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salary_payments")
        .select(
          "id, user_id, period_start, period_end, base_amount, bonus, absence_deduction, penalty_deduction, advance_deduction, net_amount, paid_at, pnl_month" as "id",
        )
        .eq("status", "active")
        .eq("salary_kind", "regular")
        .lte("period_start", end)
        .gte("period_end", start);
      if (error) throw error;
      return (data ?? []) as unknown as IssuedSalary[];
    },
  });
  const issuedFor = (userId: string) => (issued.data ?? []).filter((x) => x.user_id === userId);
  const isPaid = (userId: string) => issuedFor(userId).some((x) => x.paid_at);
  const unpaidLine = (userId: string) =>
    issuedFor(userId)
      .filter((x) => !x.paid_at)
      .sort(
        (a, b) =>
          Math.abs(Date.parse(a.period_start) - Date.parse(start)) -
          Math.abs(Date.parse(b.period_start) - Date.parse(start)),
      )[0] ?? null;

  if (!canView) {
    return <NoPermission message={ar ? "هذه الصفحة للسوبر أدمن والشركاء فقط" : "Super Admin and partners only"} />;
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title={ar ? "الرواتب والمستحقات" : "Payroll & salaries"}
        description={
          ar
            ? "الراتب النسبي حسب تاريخ التعيين، أيام الحضور، الجزاءات والمكافآت، وصافي الدفع"
            : "Prorated salary by hire date, days present, penalties, bonuses and net pay"
        }
        action={
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label className="text-xs">{ar ? "الشهر" : "Month"}</Label>
              <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            </div>
          </div>
        }
      />

      <ManagerPercentPayLines start={start} end={end} />
      <KpiGrid cols={3}>
        <KpiCard label={ar ? "إجمالي الموظفين النشطين" : "Active staff"} value={shownRows.length} tone="brand" formula={ar ? "عدد الموظفين النشطين المطابقين للبحث." : "Active employees matching the search."} details={<div className="space-y-2">{shownRows.map((row) => <div key={row.user_id} className="flex justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span>{row.employee_name}</span><span className="text-muted-foreground">{jobTitleLabel(row.job_title, ar ? "ar" : "en")}</span></div>)}</div>} />
        <KpiCard label={ar ? "الجزاءات المعلقة (الشهر)" : "Pending penalties (month)"} value={money((pendingPenalties.data ?? []).reduce((sum, row) => sum + Number(row.amount), 0))} tone={(pendingPenalties.data ?? []).length > 0 ? "bad" : undefined} formula={ar ? "مجموع الجزاءات غير المسوّاة المسجلة داخل الشهر المختار." : "Unsettled penalties recorded in the selected month."} details={<div className="space-y-2">{(pendingPenalties.data ?? []).map((row, index) => { const profile = row.user_profiles as unknown as { display_name: string | null; first_name: string } | null; return <div key={`${row.staff_id}-${index}`} className="flex justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span>{profile?.display_name || profile?.first_name || "—"}</span><span className="font-semibold tabular-nums text-destructive">{money(Number(row.amount))}</span></div>; })}</div>} />
        <KpiCard label={ar ? "إجمالي الرواتب" : "Total payroll"} value={money(shownRows.reduce((s, r) => s + Number(r.net_pay), 0))} formula={ar ? "مجموع صافي رواتب الموظفين الظاهرين بعد الجزاءات والمكافآت." : "Sum of displayed employees' net pay after penalties and bonuses."} details={<div className="space-y-2">{shownRows.map((row) => <div key={row.user_id} className="flex justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span>{row.employee_name}</span><span className="font-semibold tabular-nums">{money(Number(row.net_pay))}</span></div>)}</div>} />
      </KpiGrid>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1">
          <SmartFilterBar search={q} onSearch={setQ} placeholder={ar ? "ابحث باسم الموظف أو الوظيفة…" : "Search staff or job…"} />
        </div>
      </div>
      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-start">
                <th>{ar ? "الموظف" : "Employee"}</th>
                <th>{ar ? "تاريخ التعيين" : "Hire date"}</th>
                <th>{ar ? "الأساسي" : "Base"}</th>
                <th>{ar ? "النسبي" : "Prorated"}</th>
                <th>{ar ? "أيام الحضور" : "Days present"}</th>
                <th>{ar ? "غياب" : "Absence"}</th>
                <th>{ar ? "جزاءات" : "Penalties"}</th>
                <th>{ar ? "سلف" : "Advances"}</th>
                <th>{ar ? "يتخصم الشهر الجاي" : "Moves to next month"}</th>
                <th>{ar ? "مكافآت" : "Bonuses"}</th>
                <th>{ar ? "صافي الدفع" : "Net pay"}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {preview.isLoading && (
                <tr>
                  <td colSpan={12} className="p-6 text-center text-muted-foreground">
                    {ar ? "جاري التحميل..." : "Loading..."}
                  </td>
                </tr>
              )}
              {!preview.isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={12} className="p-6 text-center text-muted-foreground">
                    {ar ? "لا يوجد موظفون." : "No employees yet."}
                  </td>
                </tr>
              )}
              {shownRows.map((r) => (
                <tr key={r.user_id} onClick={() => setSelected(r)} className="cursor-pointer border-t hover:bg-muted/40 [&>td]:px-3 [&>td]:py-2">
                  <td className="font-medium">{r.employee_name}{r.job_title && <span className="block text-xs text-muted-foreground">{ar ? JOB_TITLES[r.job_title]?.ar : JOB_TITLES[r.job_title]?.en}</span>}</td>
                  <td>{r.hire_date ?? "—"}</td>
                  <td>{money(r.base_salary)}</td>
                  <td>{money(r.prorated_salary)}</td>
                  <td>{r.worked_days}</td>
                  <td className="text-destructive">
                    {r.absent_days > 0 ? `${r.absent_days} · ${money(r.absence_deduction)}` : "—"}
                  </td>
                  <td className="text-destructive">{money(r.penalties)}</td>
                  <td className="text-destructive">{money(r.advances)}</td>
                  <td className={Number(r.carried_forward) > 0 ? "text-amber-600" : "text-muted-foreground"}>{Number(r.carried_forward) > 0 ? money(r.carried_forward) : "—"}</td>
                  <td className="text-primary">{money(r.bonuses)}</td>
                  <td className="font-bold">{money(r.net_pay)}</td>
                  <td>
                    <div className="flex items-center gap-1">
                      {issuedFor(r.user_id).length > 1 && (
                        <Badge variant="destructive" title={ar ? "فيه أكتر من مرتب متسجل لنفس الشهر — راجعه قبل الصرف" : "More than one salary line for this month — review before paying"}>
                          {ar ? "مكرر" : "Duplicate"}
                        </Badge>
                      )}
                      {issuedFor(r.user_id).map((line) => {
                        const pm = profitMonthOf(line.period_start, line.pnl_month);
                        const moved = Boolean(line.pnl_month) && pm !== line.period_start.slice(0, 7);
                        return manage ? (
                          <Button
                            key={line.id}
                            size="sm"
                            variant="outline"
                            className={moved ? "h-7 border-primary/50 px-2 text-xs text-primary" : "h-7 px-2 text-xs"}
                            title={ar ? "المرتب ده يتحسب على أرباح أنهي شهر" : "Which month's profit this salary counts in"}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMovingMonth({ id: line.id, name: r.employee_name, period_start: line.period_start, pnl_month: line.pnl_month ?? null });
                            }}
                          >
                            {ar ? `أرباح ${monthLabel(pm, lang)}` : `Profit: ${monthLabel(pm, lang)}`}
                          </Button>
                        ) : moved ? (
                          <Badge key={line.id} variant="outline">{ar ? `أرباح ${monthLabel(pm, lang)}` : `Profit: ${monthLabel(pm, lang)}`}</Badge>
                        ) : null;
                      })}
                      {isPaid(r.user_id) ? (
                        <>
                          <Badge variant="secondary">{ar ? "اتصرف" : "Paid"}</Badge>
                          {manage && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-destructive"
                              disabled={cancelPay.isPending}
                              onClick={(e) => {
                                e.stopPropagation();
                                void askCancelPay(r);
                              }}
                            >
                              {ar ? "إلغاء الصرف" : "Undo"}
                            </Button>
                          )}
                        </>
                      ) : (
                        manage &&
                        (Number(r.prorated_salary) > 0 || unpaidLine(r.user_id)) && (
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPaying(r);
                            }}
                          >
                            {ar ? "صرف" : "Pay"}
                          </Button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        {ar
          ? "اضغط على الموظف لتعديل بياناته أو إضافة مكافأة/خصم، واضغط «صرف» لصرف مرتبه في التاريخ اللي تختاره — السلف والجزاءات بتتخصم تلقائياً ساعة الصرف. لو الخصومات أكبر من المرتب، الباقي بيتخصم الشهر الجاي."
          : "Click an employee to edit or add a bonus/penalty; press Pay to pay their salary on the date you choose — advances and penalties are deducted automatically. Anything above this month's pay is deducted next month."}
      </p>

      {reason.dialog}
      <SalaryPnlMonthDialog line={movingMonth} currency={currency} lang={lang === "ar" ? "ar" : "en"} onClose={() => setMovingMonth(null)} />
      <PaySalaryDialog row={paying} issued={paying ? unpaidLine(paying.user_id) : null} start={start} end={end} currency={currency} onClose={() => setPaying(null)} />
      <EmployeeDrawer row={selected ? rows.find((x) => x.user_id === selected.user_id) ?? selected : null} onClose={() => setSelected(null)} editable={superAdmin.data === true} canBonus={manage} currency={currency} periodEnd={end} />
    </div>
  );
}
