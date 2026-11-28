import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/format";

type Line = { item_id: string; name: string; unit: string; bar: number; main: number; qty: string };

/**
 * "Receive at the bar": the same refill the warehouse page offers (two days of last week's use,
 * capped at the main store), opened from the cashier so the bar balance stops running negative.
 * Managers move the stock straight away; anyone else sends a request for approval.
 */
export function BarReceiveDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { can, currentBranchId } = useAuth();
  const qc = useQueryClient();
  const canApprove = can("inventory.adjust");
  const [lines, setLines] = useState<Line[]>([]);

  const suggestions = useQuery({
    queryKey: ["bar-receive-suggestions", currentBranchId],
    enabled: open && Boolean(currentBranchId),
    staleTime: 0,
    queryFn: async (): Promise<Line[]> => {
      const [sug, items, bs] = await Promise.all([
        supabase.rpc("bar_refill_suggestions" as never, { _branch_id: currentBranchId!, _days: 2 } as never),
        supabase.from("inventory_items").select("id,name,name_ar,unit").eq("is_active", true),
        supabase.from("branch_stock").select("item_id,quantity,bar_quantity").eq("branch_id", currentBranchId!),
      ]);
      if (sug.error) throw sug.error;
      if (items.error) throw items.error;
      if (bs.error) throw bs.error;
      const info = new Map(items.data.map((i) => [i.id, i]));
      const stock = new Map(bs.data.map((r) => [r.item_id, r]));
      return ((sug.data ?? []) as unknown as { item_id: string; suggested: number }[])
        .filter((r) => Number(r.suggested) > 0 && info.has(r.item_id))
        .map((r) => {
          const i = info.get(r.item_id)!;
          const s = stock.get(r.item_id);
          const bar = Number(s?.bar_quantity ?? 0);
          return {
            item_id: r.item_id,
            name: i.name_ar || i.name,
            unit: i.unit,
            bar,
            main: Number(s?.quantity ?? 0) - bar,
            qty: String(Number(r.suggested)),
          };
        });
    },
  });

  useEffect(() => {
    if (suggestions.data) setLines(suggestions.data);
  }, [suggestions.data]);

  const submit = useMutation({
    mutationFn: async () => {
      const items = lines
        .map((l) => ({ item_id: l.item_id, quantity: Number(l.qty) }))
        .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
      if (items.length === 0) throw new Error("مفيش كميات للتحويل");
      const { data: id, error } = await supabase.rpc("request_stock_transfer", { _branch_id: currentBranchId!, _items: items });
      if (error) throw error;
      if (canApprove) {
        const { error: e2 } = await supabase.rpc("decide_stock_transfer", { _id: id as unknown as string, _approve: true });
        if (e2) throw e2;
      }
      return items.length;
    },
    onSuccess: (n) => {
      toast.success(canApprove ? `البار استلم ${n} صنف من المخزن` : `اتبعت طلب استلام ${n} صنف للمدير`);
      for (const key of ["bar-low-stock", "warehouse-stock", "stock-transfers", "bar-receive-suggestions"])
        qc.invalidateQueries({ queryKey: [key] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const fmt = (v: number) => v.toLocaleString("ar-EG", { maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>استلام البار من المخزن</DialogTitle>
          <DialogDescription>
            الكميات المقترحة تكفي يومين على حسب استهلاك الأسبوع اللي فات. عدّل أي كمية قبل ما تأكد، أو خليها صفر عشان تشيل الصنف.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 max-h-[50vh] overflow-y-auto px-1">
          {suggestions.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">بنحسب الكميات…</p>
          ) : lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">البار مكفّي، مفيش حاجة محتاجة تتحول.</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {lines.map((l, i) => (
                <li key={l.item_id} className="flex items-center justify-between gap-3 p-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">
                      في البار {fmt(l.bar)} · في المخزن {fmt(l.main)} {l.unit}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Input
                      aria-label={`كمية ${l.name}`}
                      inputMode="decimal"
                      className="h-9 w-24 text-center"
                      value={l.qty}
                      onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                    />
                    <span className="w-8 text-xs text-muted-foreground">{l.unit}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            إلغاء
          </Button>
          <Button disabled={lines.length === 0 || submit.isPending} onClick={() => submit.mutate()}>
            {canApprove ? "استلم دلوقتي" : "ابعت الطلب للمدير"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
