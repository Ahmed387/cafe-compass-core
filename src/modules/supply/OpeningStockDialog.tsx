import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/format";
import { searchKey } from "@/lib/item-search";
import { bulkFactor, bulkUnit, downloadMaterialsSheet, matchSheetRows, readMaterialsSheet } from "@/lib/stock-excel";
import { openingLines } from "./opening-lines";
import { unitLabel } from "./units";

type Item = { id: string; name: string; name_ar: string | null; unit: string; cost_per_unit: number | string | null; is_active: boolean | null };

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
  // Kilos and litres by default: that is how stock is counted on the shelf (12 l of milk, not 12000 ml).
  const [bulk, setBulk] = useState(true);
  const [emptyOnly, setEmptyOnly] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const factorOf = (i: Item) => (bulk ? bulkFactor(i.unit) : 1);
  const shownUnit = (i: Item) => (bulk ? bulkUnit(i.unit) : i.unit);

  const active = useMemo(() => items.filter((i) => i.is_active !== false), [items]);
  const shown = useMemo(() => {
    const k = searchKey(term);
    const base = emptyOnly ? active.filter((i) => stockOf(i.id) <= 0) : active;
    return k ? base.filter((i) => searchKey(`${i.name} ${i.name_ar ?? ""}`).includes(k)) : base;
  }, [active, term, emptyOnly, stockOf]);
  const lines = openingLines(qty, cost, active, factorOf);

  const switchUnits = (next: boolean) => {
    if (next === bulk) return;
    // Keep what was typed meaning the same amount: 12 l ↔ 12000 ml.
    const scale = (id: string, v: string, up: boolean) => {
      const item = active.find((i) => i.id === id);
      const f = item ? bulkFactor(item.unit) : 1;
      const n = Number(v);
      if (v === "" || !Number.isFinite(n)) return v;
      return String(Math.round((up ? n * f : n / f) * 1e6) / 1e6);
    };
    // Going to bulk: quantities shrink (÷f) and per-unit costs grow (×f); the reverse going back.
    setQty((s) => Object.fromEntries(Object.entries(s).map(([id, v]) => [id, scale(id, v, !next)])));
    setCost((s) => Object.fromEntries(Object.entries(s).map(([id, v]) => [id, scale(id, v, next)])));
    setBulk(next);
  };

  const importSheet = async (file: File) => {
    try {
      const rows = await readMaterialsSheet(file);
      const matched = matchSheetRows(rows, active);
      // The sheet is always in kilos / litres / pieces.
      setBulk(true);
      setQty((s) => ({ ...s, ...matched.qty }));
      setCost((s) => ({ ...s, ...matched.price }));
      setUnmatched(matched.unmatched);
      const n = Object.keys(matched.qty).length;
      toast.success(`اتقرا الشيت: ${n} خامة ليها كمية. راجعها تحت ودوس حفظ.`);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };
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
      setUnmatched([]);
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
          وقيمته بس، ومش بتأثر على الدرج ولا المصاريف. مثال: لبن 12 لتر واللتر بـ 46 ج = 552 ج.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="وحدة الإدخال">
            <button
              type="button"
              className={`px-3 py-1.5 text-xs ${bulk ? "bg-primary text-primary-foreground" : ""}`}
              onClick={() => switchUnits(true)}
            >
              بالكيلو واللتر
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs ${!bulk ? "bg-primary text-primary-foreground" : ""}`}
              onClick={() => switchUnits(false)}
            >
              بالجرام والمللي
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={emptyOnly} onChange={(e) => setEmptyOnly(e.target.checked)} />
            اللي رصيدها صفر بس
          </label>
          <div className="ms-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void downloadMaterialsSheet(active, stockOf)}>
              <Download className="me-1 size-4" />
              نزّل شيت Excel
            </Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="me-1 size-4" />
              ارفع الشيت
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importSheet(f);
              }}
            />
          </div>
        </div>
        {unmatched.length > 0 && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            أسماء في الشيت مش لاقيلها خامة: {unmatched.join("، ")}. ضيفها من "إضافة خامة" وارفع الشيت تاني.
          </p>
        )}
        <Input placeholder="دوّر على خامة…" value={term} onChange={(e) => setTerm(e.target.value)} />
        <div className="max-h-[50vh] overflow-y-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-xs">
              <tr>
                <th className="p-2 text-start">الخامة</th>
                <th className="p-2 text-start">الرصيد الحالي</th>
                <th className="p-2 text-start">الكمية الابتدائية</th>
                <th className="p-2 text-start">سعر الوحدة</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className="border-t">
                  <td className="p-2">
                    {i.name_ar || i.name}{" "}
                    <span className="text-xs text-muted-foreground">({unitLabel(shownUnit(i))})</span>
                  </td>
                  <td className="p-2 tabular-nums">{Math.round((stockOf(i.id) / factorOf(i)) * 1000) / 1000}</td>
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
                      placeholder={String(Math.round(Number(i.cost_per_unit ?? 0) * factorOf(i) * 10000) / 10000)}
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
