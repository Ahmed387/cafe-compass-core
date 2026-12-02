import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/format";

type Key = "sales" | "profit" | "others" | "expenses" | "treasury" | "payroll" | "shifts";
type Visibility = {
  switches: Record<Key, boolean>;
  partners: Array<{
    partner_id: string;
    name: string;
    linked: boolean;
    overrides: Partial<Record<Key, boolean>>;
  }>;
};

const ROWS: Array<{ key: Key; label: string; hint: string }> = [
  { key: "sales", label: "المبيعات", hint: "مبيعات اليوم والشهر والتقارير" },
  { key: "profit", label: "قائمة الدخل وصافي الربح", hint: "صافي الربح والتكاليف" },
  { key: "expenses", label: "المصروفات", hint: "قائمة المصروفات" },
  { key: "others", label: "أرقام باقي الشركاء", hint: "رأس مال ونسب وأرصدة الشركاء التانيين" },
  { key: "payroll", label: "الرواتب", hint: "رواتب الموظفين" },
  { key: "shifts", label: "الورديات وعجز الدرج", hint: "تفاصيل كل وردية" },
  { key: "treasury", label: "الخزنة", hint: "كل حركة الفلوس في الخزنة" },
];

const rpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: Error | null }>;

/**
 * What partners see, kept simple: one switch per area for every partner. The partner's own
 * account (capital, share, profit, withdrawals) is always visible to them. One partner can
 * differ from the rest under "متقدم". Enforced in the database, not only in the screens.
 */
export function PartnerVisibilityCard() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["partner-visibility"],
    queryFn: async () => {
      const { data, error } = await rpc("get_partner_visibility");
      if (error) throw error;
      return data as Visibility;
    },
  });

  const save = useMutation({
    mutationFn: async (v: { key: Key; on: boolean | null; partnerId?: string }) => {
      const { error } = await rpc("set_partner_visibility", {
        _key: v.key,
        _on: v.on,
        _partner_id: v.partnerId ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-visibility"] });
      toast.success("اتحفظ. الشريك هيشوف التغيير أول ما يفتح السيستم تاني.");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const data = q.data;
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="text-base">الشريك يشوف إيه</CardTitle>
        <p className="text-xs text-muted-foreground">
          حساب الشريك نفسه (رأس ماله، نسبته، أرباحه، طلبات السحب) بيظهر له دايمًا.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {!data && (
          <p className="text-sm text-muted-foreground">
            {q.isError ? "مقدرتش أحمّل الإعدادات" : "بيحمّل..."}
          </p>
        )}
        {data &&
          ROWS.map((r) => (
            <label key={r.key} className="flex items-center justify-between gap-3">
              <span className="text-sm">
                {r.label}
                <span className="block text-xs text-muted-foreground">{r.hint}</span>
              </span>
              <Switch
                aria-label={r.label}
                checked={Boolean(data.switches[r.key])}
                disabled={save.isPending}
                onCheckedChange={(on) => save.mutate({ key: r.key, on })}
              />
            </label>
          ))}

        {data && data.partners.length > 0 && (
          <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              متقدم: شريك معيّن يشوف غير الباقيين
            </summary>
            <div className="mt-3 space-y-4">
              {data.partners.map((p) => (
                <div key={p.partner_id} className="space-y-2">
                  <div className="font-medium">{p.name}</div>
                  {!p.linked ? (
                    <p className="text-xs text-muted-foreground">
                      مش مربوط بحساب دخول، فمفيش حاجة يشوفها.
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {ROWS.map((r) => {
                        const own = p.overrides[r.key];
                        const value = own === undefined ? "all" : own ? "on" : "off";
                        return (
                          <label
                            key={r.key}
                            className="flex items-center justify-between gap-2 rounded border px-2 py-1"
                          >
                            <span className="text-xs">{r.label}</span>
                            <select
                              className="rounded border bg-background px-1 py-0.5 text-xs"
                              value={value}
                              disabled={save.isPending}
                              onChange={(e) =>
                                save.mutate({
                                  key: r.key,
                                  partnerId: p.partner_id,
                                  on: e.target.value === "all" ? null : e.target.value === "on",
                                })
                              }
                            >
                              <option value="all">
                                زي الباقيين ({data.switches[r.key] ? "يشوف" : "ميشوفش"})
                              </option>
                              <option value="on">يشوف</option>
                              <option value="off">ميشوفش</option>
                            </select>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
