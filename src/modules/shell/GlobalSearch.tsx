import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  Coffee,
  FileText,
  LayoutGrid,
  Receipt,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";

import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { HUBS, tabPages, type HubTab } from "@/modules/shell/hubs";

type Hit = {
  key: string;
  group: string;
  icon: typeof Search;
  title: string;
  sub?: string | undefined;
  go: () => void;
};

/** Escape characters PostgREST filters treat specially. */
const clean = (s: string) => s.replace(/[%,()*\\]/g, " ").trim();

/**
 * One box to find anything: pages, menu items, stock items, invoices (by number, name
 * or phone), customers and expenses. Each group only searches what the user may see.
 */
export function GlobalSearch() {
  const { t, lang } = useI18n();
  const ar = lang === "ar";
  const { can, me } = useAuth();
  const navigate = useNavigate();
  const currency = me?.company?.currency ?? "EGP";
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = setTimeout(() => setTerm(clean(text)), 250);
    return () => clearTimeout(id);
  }, [text]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const isSuper = me?.roleNames.includes("Super Admin") ?? false;
  const allowed = (p: HubTab) =>
    (!p.superAdminOnly || isSuper) &&
    (!p.permission || can(p.permission) || (p.anyPermission ?? []).some((k) => can(k)));

  const go = (to: string, search?: Record<string, unknown>) => () => {
    setOpen(false);
    setText("");
    navigate({ to, search: (search ?? {}) as never });
  };

  const pages = useMemo<Hit[]>(() => {
    if (term.length < 1) return [];
    const needle = term.toLowerCase();
    const seen = new Set<string>();
    const out: Hit[] = [];
    for (const hub of HUBS)
      for (const tab of hub.tabs)
        for (const page of tabPages(tab)) {
          if (seen.has(page.to) || !allowed(page)) continue;
          const label = t(page.labelKey);
          if (label.toLowerCase().includes(needle) || page.to.includes(needle)) {
            seen.add(page.to);
            out.push({
              key: `p${page.to}`,
              group: ar ? "صفحات" : "Pages",
              icon: LayoutGrid,
              title: label,
              sub: t(hub.labelKey),
              go: go(page.to),
            });
          }
        }
    return out.slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, lang, me]);

  const data = useQuery({
    queryKey: ["global-search", term],
    enabled: term.length >= 2,
    staleTime: 15_000,
    queryFn: async () => {
      const like = `%${term}%`;
      const digits = term.replace(/\D/g, "");
      const none = Promise.resolve({ data: [] as never[] });
      const [products, items, orders, customers, expenses] = await Promise.all([
        can("products.view")
          ? supabase
              .from("products")
              .select("id, name, name_ar, base_price, is_active")
              .or(`name.ilike.${like},name_ar.ilike.${like}`)
              .limit(5)
          : none,
        can("inventory.view")
          ? supabase
              .from("inventory_items")
              .select("id, name, name_ar, unit")
              .or(`name.ilike.${like},name_ar.ilike.${like}`)
              .eq("is_active", true)
              .limit(5)
          : none,
        can("pos.view")
          ? supabase
              .from("orders")
              .select(
                "id, order_number, total, customer_name, customer_phone, business_date, status",
              )
              .or(
                [
                  `order_number.ilike.${like}`,
                  `customer_name.ilike.${like}`,
                  digits.length >= 3 ? `customer_phone.ilike.%${digits}%` : null,
                ]
                  .filter(Boolean)
                  .join(","),
              )
              .order("created_at", { ascending: false })
              .limit(5)
          : none,
        can("loyalty.view")
          ? supabase
              .from("customers")
              .select("id, name, phone, code")
              .or(
                [
                  `name.ilike.${like}`,
                  `code.ilike.${like}`,
                  digits.length >= 3 ? `phone.ilike.%${digits}%` : null,
                ]
                  .filter(Boolean)
                  .join(","),
              )
              .limit(5)
          : none,
        can("expenses.view")
          ? supabase
              .from("expenses")
              .select("id, amount, description, vendor, expense_date")
              .eq("status", "active")
              .or(`description.ilike.${like},vendor.ilike.${like}`)
              .order("expense_date", { ascending: false })
              .limit(5)
          : none,
      ]);
      return {
        products: (products.data ?? []) as Array<{
          id: string;
          name: string;
          name_ar: string | null;
          base_price: number;
          is_active: boolean;
        }>,
        items: (items.data ?? []) as Array<{
          id: string;
          name: string;
          name_ar: string | null;
          unit: string | null;
        }>,
        orders: (orders.data ?? []) as Array<{
          id: string;
          order_number: string;
          total: number;
          customer_name: string | null;
          customer_phone: string | null;
          business_date: string | null;
          status: string;
        }>,
        customers: (customers.data ?? []) as Array<{
          id: string;
          name: string | null;
          phone: string | null;
          code: string | null;
        }>,
        expenses: (expenses.data ?? []) as Array<{
          id: string;
          amount: number;
          description: string | null;
          vendor: string | null;
          expense_date: string;
        }>,
      };
    },
  });

  const money = (v: number) => formatMoney(Number(v), currency, lang);
  const r = data.data;
  const hits: Hit[] = [
    ...pages,
    ...(r?.products ?? []).map((p) => ({
      key: `m${p.id}`,
      group: ar ? "المنيو" : "Menu",
      icon: Coffee,
      title: p.name_ar || p.name,
      sub: `${money(p.base_price)}${p.is_active ? "" : ar ? " · متوقف" : " · inactive"}`,
      go: go("/menu-studio"),
    })),
    ...(r?.items ?? []).map((i) => ({
      key: `i${i.id}`,
      group: ar ? "المخزون" : "Stock",
      icon: Boxes,
      title: i.name_ar || i.name,
      sub: i.unit ?? undefined,
      go: go("/inventory", { tab: "stock" }),
    })),
    ...(r?.orders ?? []).map((o) => ({
      key: `o${o.id}`,
      group: ar ? "الفواتير" : "Invoices",
      icon: Receipt,
      title: `#${o.order_number} · ${money(o.total)}`,
      sub: [o.customer_name, o.customer_phone, o.business_date].filter(Boolean).join(" · "),
      go: go(`/orders/${o.id}`),
    })),
    ...(r?.customers ?? []).map((c) => ({
      key: `c${c.id}`,
      group: ar ? "العملاء" : "Customers",
      icon: Users,
      title: c.name || c.phone || c.code || "—",
      sub: [c.phone, c.code].filter(Boolean).join(" · "),
      go: go("/loyalty"),
    })),
    ...(r?.expenses ?? []).map((e) => ({
      key: `e${e.id}`,
      group: ar ? "المصروفات" : "Expenses",
      icon: Wallet,
      title: `${e.description || e.vendor || "—"} · ${money(e.amount)}`,
      sub: e.expense_date,
      go: go("/expenses"),
    })),
  ];
  const groups = [...new Set(hits.map((h) => h.group))];
  const showPanel = open && term.length >= 1;

  return (
    <div ref={boxRef} className="relative">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && hits[0]) hits[0].go();
        }}
        placeholder={
          ar
            ? "دوّر على أي حاجة: صنف، خامة، رقم فاتورة، عميل، تليفون، مصروف، صفحة…"
            : "Search anything: item, stock, invoice #, customer, phone, expense, page…"
        }
        className="h-11 rounded-xl ps-9 pe-9"
        aria-label={ar ? "بحث" : "Search"}
      />
      {text && (
        <button
          type="button"
          onClick={() => {
            setText("");
            setTerm("");
          }}
          className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          aria-label={ar ? "مسح" : "Clear"}
        >
          <X className="size-4" />
        </button>
      )}
      {showPanel && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-[70vh] overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg">
          {groups.map((g) => (
            <div key={g} className="py-1">
              <p className="px-3 py-1 text-[11px] font-semibold text-muted-foreground">{g}</p>
              {hits
                .filter((h) => h.group === g)
                .map((h) => (
                  <button
                    key={h.key}
                    type="button"
                    onClick={h.go}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-muted"
                  >
                    <h.icon className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{h.title}</span>
                      {h.sub && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {h.sub}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
            </div>
          ))}
          {hits.length === 0 && (
            <p className={cn("flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground")}>
              <FileText className="size-4" />
              {term.length < 2 || data.isFetching
                ? ar
                  ? "بدوّر…"
                  : "Searching…"
                : ar
                  ? "مفيش نتايج"
                  : "No results"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
