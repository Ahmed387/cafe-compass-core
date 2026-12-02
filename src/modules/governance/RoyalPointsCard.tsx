import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TypedConfirmDialog } from "@/components/shared/TypedConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/format";
import { ROYAL_POINTS_KEY, royalConfig, type RoyalConfig } from "@/lib/royal-points";

/**
 * Royal points, kept simple: one switch and one number. Counting per item or per visit and a daily
 * cap sit under "متقدم" for owners who want them.
 */
export function RoyalPointsCard({ canReset = false, onChanged }: { canReset?: boolean; onChanged?: () => void } = {}) {
  const queryClient = useQueryClient();
  const [resetOpen, setResetOpen] = useState(false);
  const reset = useMutation({
    mutationFn: async () => {
      const { data, error } = await (
        supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ data: unknown; error: Error | null }>
      )("reset_royal_points", { _customer_id: null });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (n) => {
      setResetOpen(false);
      toast.success(`اتصفّرت النقاط الملكية (${n} عميل). العد بيبدأ من الأول.`);
      onChanged?.();
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const row = useQuery({
    queryKey: ["royal-points-settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", ROYAL_POINTS_KEY)
        .is("branch_id", null)
        .maybeSingle();
      if (error) throw error;
      return royalConfig(data?.value);
    },
  });
  const [draft, setDraft] = useState<RoyalConfig>(royalConfig(null));
  useEffect(() => {
    if (row.data) setDraft(row.data);
  }, [row.data]);

  const save = useMutation({
    mutationFn: async (next: RoyalConfig) => {
      // The four-argument version is new; the generated types catch up on the next type generation.
      const { error } = await (
        supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: Error | null }>
      )("set_visit_rewards", {
        _enabled: next.enabled,
        _visits_per_reward: next.perReward,
        _mode: next.mode,
        _daily_cap: next.dailyCap,
      });
      if (error) throw error;
    },
    onSuccess: (_d, next) => {
      queryClient.invalidateQueries({ queryKey: ["royal-points-settings"] });
      queryClient.invalidateQueries({ queryKey: ["pos-settings"] });
      onChanged?.();
      toast.success(
        next.enabled ? "نقاط رويال شغالة." : "نقاط رويال متوقفة، ومش هتظهر في الكاشير.",
      );
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>نقاط رويال (Royal points)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm">
            {draft.enabled ? "شغالة" : "متوقفة"}
            <span className="block text-xs text-muted-foreground">
              الزبون بيتعرف برقم تليفونه أو كارته. النقاط بتتحسب بس على الفاتورة المدفوعة.
            </span>
          </span>
          <Switch
            checked={draft.enabled}
            disabled={save.isPending}
            onCheckedChange={(on) => {
              const next = { ...draft, enabled: on };
              setDraft(next);
              save.mutate(next);
            }}
          />
        </label>

        <label className="flex flex-wrap items-center gap-2 text-sm">
          كل
          <Input
            type="number"
            min={2}
            max={100}
            className="h-9 w-20"
            value={draft.perReward}
            onChange={(e) => setDraft((d) => ({ ...d, perReward: Number(e.target.value) || 2 }))}
          />
          {draft.mode === "visit" ? "زيارات" : "مشروبات"} = مشروب واحد مجاني
        </label>

        <details className="rounded-md border p-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">متقدم (اختياري)</summary>
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={draft.mode === "item" ? "default" : "outline"}
                onClick={() => setDraft((d) => ({ ...d, mode: "item" }))}
              >
                نقطة لكل مشروب (الافتراضي)
              </Button>
              <Button
                size="sm"
                variant={draft.mode === "visit" ? "default" : "outline"}
                onClick={() => setDraft((d) => ({ ...d, mode: "visit" }))}
              >
                نقطة لكل زيارة في اليوم
              </Button>
            </div>
            <label className="flex flex-wrap items-center gap-2">
              أقصى نقاط في اليوم للزبون الواحد
              <Input
                type="number"
                min={0}
                max={50}
                className="h-9 w-20"
                value={draft.dailyCap}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, dailyCap: Math.max(0, Number(e.target.value) || 0) }))
                }
              />
              <span className="text-xs text-muted-foreground">(0 = من غير حد)</span>
            </label>
            {canReset && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={reset.isPending}
                  onClick={() => setResetOpen(true)}
                >
                  صفّر النقاط لكل العملاء
                </Button>
                <span className="text-xs text-muted-foreground">
                  نقاط كل العملاء بترجع صفر ويبدأوا العد من الأول. كل تصفير بيتسجل في حركات العميل
                  وفي سجل المراجعة.
                </span>
                <TypedConfirmDialog
                  open={resetOpen}
                  onOpenChange={setResetOpen}
                  title="تصفير النقاط الملكية لكل العملاء؟"
                  description="نقاط كل العملاء هترجع صفر، واللي كان قرّب من مشروب مجاني هيبدأ من الأول. الكاش باك والمحافظ مش هيتأثروا."
                  word="صفّر"
                  confirmLabel="صفّر للكل"
                  pending={reset.isPending}
                  onConfirm={() => reset.mutate()}
                />
              </div>
            )}
          </div>
        </details>

        <p className="text-xs text-muted-foreground">
          مثال: لو كتبت 6، الزبون اللي اشترى 6 مشروبات بياخد السابع مجاناً. الكاش باك نظام تاني
          مستقل وإعداداته فوق.
        </p>
        <Button onClick={() => save.mutate(draft)} disabled={save.isPending}>
          حفظ
        </Button>
      </CardContent>
    </Card>
  );
}
