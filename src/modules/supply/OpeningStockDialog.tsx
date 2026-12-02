import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/format";
import { searchKey } from "@/lib/item-search";

type Item = { id: string; name: string; name_ar: string | null; unit: string; cost_per_unit: number | string | null; is_active: boolean | null };

export type OpeningLine = { item_id: string; qty: number; unit_cost: number };

/** Lines worth sending: a positive quantity, and a cost that is a number (0 when left empty). */
export function openingLines(qty: Record<string, string>, cost: Record<string, string>, items: Item[]): OpeningLine[] {
  return items
    .map((i) => ({
      item_id: i.id,
      qty: Number(qty[i.id] ?? 0),
      unit_cost: cost[i.id] === undefined || cost[i.id] === "" ? Number(i.cost_per_unit ?? 0) : Number(cost[i.id]),
    }))
    .filter((l) => Number.isFinite(l.qty) && l.qty > 0 && Number.isFinite(l.unit_cost) && l.unit_cost >= 0);
}

/**
 * Opening quantities for many raw materials at once. Each one is recorded as an "opening balance"
 * stock entry at its cost: it adds stock and value, and does not touch the cash drawer or expenses.
 */
export function OpeningStockDialog({
  open,
  onOpenChange,
  items,
  branchId,
  stockOf,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  items: Item[];
  branchId: string | null;
  stockOf: (itemId: string) => number;
}) {
  const queryClient = useQueryClient();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cost, setCost] = useState<Record<string, string>>({});
  const [term, setTerm] = useState("");

  const active = useMemo(() => items.filter((i) => i.is_active !== false), [items]);
  const shown = useMemo(() => {
    const k = searchKey(term);
    return k ? active.filter((i) => searchKey(`${i.name} ${i.name_ar ?? ""}`).includes(k)) : active;
  }, [active, term]);
  const lines = openingLines(qty, cost, active);
  const value = lines.reduce((s, l) => s + l.qty * l.unit_cost, 0);

  const save = useMutation({
    mutationFn: async () => {
      // The RPC is new; the generated types catch up on the next type generation.
      const { data, error } = await (supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: Error | null }>)("set_opening_stock", {
        _branch_id: branchId,
        _items: lines,
      });
      if (error) throw error;
      return data as { items: number };
    },
    onSuccess: (data) => {
      toast.success(`تم تسجيل الكمية الابتدائية لـ ${data?.items ?? lines.length} خامة.`);
      setQty({});
      setCost({});
      onOpenChange(false);
      for (const key of ["branch-stock", "stock-movements", "inventory-items", "products"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>الكمية الابتدائية للخامات</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          اكتب الكمية الموجودة فعلاً عندك دلوقتي لكل خامة. بتتسجل بسعر التكلفة كـ "رصيد افتتاحي"، فبتزوّد المخزن
          وقيمته بس، ومش بتأثر على الدرج ولا المصاريف. مثال: لبن 12000 مل بتكلفة 0.046 = 552 ج.
        </p>
        <Input placeholder="دوّر على خامة…" value={term} onChange={(e) => setTerm(e.target.value)} />
        <div className="max-h-[50vh] overflow-y-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-xs">
              <tr>
                <th className="p-2 text-start">الخامة</th>
                <th className="p-2 text-start">الرصيد الحالي</th>
                <th className="p-2 text-start">الكمية الابتدائية</th>
                <th className="p-2 text-start">تكلفة الوحدة</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className="border-t">
                  <td className="p-2">
                    {i.name_ar || i.name} <span className="text-xs text-muted-foreground">({i.unit})</span>
                  </td>
                  <td className="p-2 tabular-nums">{stockOf(i.id)}</td>
                  <td className="p-2">
                    <Input
                      type="number"
                      min={0}
                      inputMode="decimal"
                      className="h-8 w-28"
                      value={qty[i.id] ?? ""}
                      onChange={(e) => setQty((s) => ({ ...s, [i.id]: e.target.value }))}
                    />
                  </td>
                  <td className="p-2">
                    <Input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      className="h-8 w-24"
                      placeholder={String(Number(i.cost_per_unit ?? 0))}
                      value={cost[i.id] ?? ""}
                      onChange={(e) => setCost((s) => ({ ...s, [i.id]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {lines.length} خامة · قيمة {value.toFixed(2)} ج
          </span>
          <Button disabled={!branchId || lines.length === 0 || save.isPending} onClick={() => save.mutate()}>
            حفظ الكمية الابتدائية
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
