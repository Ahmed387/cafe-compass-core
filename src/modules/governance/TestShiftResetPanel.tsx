import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eraser } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TypedConfirmDialog } from "@/components/shared/TypedConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/format";

type ShiftRow = {
  id: string;
  opened_at: string;
  closing_cash: number | null;
  variance: number | null;
};

/** Super-admin: remove a single closed test shift (orders, payments, expenses) with an audit reason. */
export function TestShiftResetPanel() {
  const qc = useQueryClient();
  const isSuper = useQuery({
    queryKey: ["is-super-admin"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_super_admin");
      if (error) throw error;
      return Boolean(data);
    },
  });
  const shifts = useQuery({
    queryKey: ["test-shift-candidates"],
    enabled: isSuper.data === true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("shifts")
        .select("id, opened_at, closing_cash, variance")
        .eq("status", "closed")
        .order("opened_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as ShiftRow[];
    },
  });
  const ids = (shifts.data ?? []).map((s) => s.id);
  const sales = useQuery({
    queryKey: ["test-shift-candidates-sales", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("shift_id, total, status")
        .in("shift_id", ids);
      if (error) throw error;
      const byShift = new Map<string, { orders: number; total: number }>();
      for (const o of data ?? []) {
        if (!o.shift_id || o.status === "cancelled") continue;
        const cur = byShift.get(o.shift_id) ?? { orders: 0, total: 0 };
        byShift.set(o.shift_id, { orders: cur.orders + 1, total: cur.total + Number(o.total ?? 0) });
      }
      return byShift;
    },
  });
  const [target, setTarget] = useState<ShiftRow | null>(null);
  const reset = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { error } = await supabase.rpc("reset_test_shift" as never, {
        _shift_id: id,
        _reason: reason,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      setTarget(null);
      toast.success("اتمسحت الوردية التجريبية، والعملية اتسجلت في سجل التغييرات");
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  if (isSuper.data !== true) return null;
  const when = (iso: string) => new Date(iso).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" });
  const targetSales = target ? sales.data?.get(target.id) : undefined;

  return (
    <Card className="rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Eraser className="size-4 text-destructive" />
          حذف وردية تجريبية
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          للورديات اللي اتفتحت للتجربة بس. بيمسح الوردية وطلباتها ومدفوعاتها ومصروفاتها نهائيًا. حركات المخزن والخزنة مش بتترجع.
        </p>
      </CardHeader>
      <CardContent>
        <div className="divide-y rounded-xl border">
          {(shifts.data ?? []).map((s) => {
            const v = Number(s.variance ?? 0);
            const sold = sales.data?.get(s.id);
            const real = (sold?.orders ?? 0) > 5;
            return (
              <div key={s.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{when(s.opened_at)}</div>
                  <div className="text-xs text-muted-foreground">
                    {sold ? `${sold.orders.toLocaleString("ar-EG")} طلب · ${sold.total.toLocaleString("ar-EG")} ج.م` : "من غير طلبات"}
                    {" · "}نقدية معدودة: {Number(s.closing_cash ?? 0).toLocaleString("ar-EG")}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {real && <Badge variant="outline">شكلها وردية حقيقية</Badge>}
                  {v !== 0 && (
                    <Badge variant={v < 0 ? "destructive" : "success"}>
                      {v.toLocaleString("ar-EG")}
                    </Badge>
                  )}
                  <Button size="sm" variant="outline" className="text-destructive" disabled={reset.isPending} onClick={() => setTarget(s)}>
                    حذف
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
      <TypedConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title="حذف الوردية دي نهائيًا؟"
        description={
          target
            ? `وردية ${when(target.opened_at)}${targetSales ? `، فيها ${targetSales.orders.toLocaleString("ar-EG")} طلب بـ ${targetSales.total.toLocaleString("ar-EG")} ج.م` : ""}. الحذف ده مش بيترجع.`
            : ""
        }
        word="حذف"
        askReason
        confirmLabel="احذف الوردية"
        pending={reset.isPending}
        onConfirm={(reason) => target && reset.mutate({ id: target.id, reason })}
      />
    </Card>
  );
}
