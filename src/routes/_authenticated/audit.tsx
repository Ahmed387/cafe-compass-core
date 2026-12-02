import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { EmptyState, NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TypedConfirmDialog } from "@/components/shared/TypedConfirmDialog";
import { useAuth } from "@/lib/auth";
import { auditLabels } from "@/lib/audit-labels";
import { formatDateTime, friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { title: "Audit log — 20s Coffee" },
      { name: "description", content: "Append-only trail of sensitive actions in the system." },
      { property: "og:title", content: "Audit log — 20s Coffee" },
      { property: "og:description", content: "Append-only trail of sensitive system actions." },
    ],
  }),
  component: AuditPage,
});

function AuditPage() {
  const { t, lang } = useI18n();
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [limit, setLimit] = useState(200);

  const { data, isFetching } = useQuery({
    queryKey: ["audit-logs", limit],
    placeholderData: (prev) => prev,
    enabled: can("audit.view"),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select(
          "id, action, module, entity_type, entity_id, created_at, reason, new_values, user_id, user_profiles(display_name, first_name, last_name)",
        )
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data ?? [];
    },
  });

  const rows = useMemo(() => data ?? [], [data]);

  const qc = useQueryClient();
  const isSuper = useQuery({
    queryKey: ["is-super-admin"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_super_admin");
      if (error) throw error;
      return Boolean(data);
    },
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const clearAll = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("clear_audit_logs" as never);
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (n) => {
      setConfirmClear(false);
      toast.success(
        lang === "ar"
          ? `اتمسح سجل المراجعة كله (${n.toLocaleString("ar-EG")} سطر)`
          : `Audit log cleared (${n} rows)`,
      );
      qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const labels = auditLabels(t, lang === "ar" ? "ar" : "en");
  const actionLabel = labels.action;
  const moduleLabel = labels.module;
  const entityLabel = labels.entity;
  const toneOf = labels.tone;
  const userLabel = (row: (typeof rows)[number]) => {
    const profile = row.user_profiles;
    if (!profile) return t("audit.system");
    return (
      profile.display_name ||
      [profile.first_name, profile.last_name].filter(Boolean).join(" ") ||
      t("audit.system")
    );
  };

  const modules = useMemo(() => Array.from(new Set(rows.map((r) => r.module))).sort(), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (moduleFilter !== "all" && row.module !== moduleFilter) return false;
      if (!q) return true;
      return [
        actionLabel(row.action),
        row.action,
        moduleLabel(row.module),
        userLabel(row),
        row.entity_type ?? "",
        row.entity_id ?? "",
        row.reason ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, moduleFilter, lang]);

  if (!can("audit.view")) return <NoPermission message={t("common.noAccess")} />;

  return (
    <div className="animate-fade-in">
      <PageHeader title={t("audit.title")} description={t("audit.subtitle")} />

      {isSuper.data === true && rows.length > 0 && (
        <div className="mb-4 flex justify-end">
          <Button
            variant="outline"
            className="text-destructive"
            disabled={clearAll.isPending}
            onClick={() => setConfirmClear(true)}
          >
            <Trash2 className="size-4" />
            {lang === "ar" ? "مسح سجل المراجعة كله" : "Clear the whole audit log"}
          </Button>
        </div>
      )}
      <TypedConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={lang === "ar" ? "مسح سجل المراجعة كله؟" : "Clear the whole audit log?"}
        description={
          lang === "ar"
            ? "كل الأسطر اللي في السجل هتتمسح نهائيًا، ومش هتقدر ترجعها. أي حاجة تتعمل بعد كده هتتسجل من جديد."
            : "Every row in the log is deleted for good. Anything done afterwards is logged again."
        }
        word={lang === "ar" ? "مسح" : "clear"}
        confirmLabel={lang === "ar" ? "امسح السجل" : "Clear log"}
        pending={clearAll.isPending}
        onConfirm={() => clearAll.mutate()}
      />

      {rows.length === 0 ? (
        <EmptyState message={t("audit.empty")} />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("audit.search")}
              className="sm:max-w-sm"
            />
            <Select value={moduleFilter} onValueChange={setModuleFilter}>
              <SelectTrigger className="sm:w-52">
                <SelectValue placeholder={t("audit.allModules")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("audit.allModules")}</SelectItem>
                {modules.map((m) => (
                  <SelectItem key={m} value={m}>
                    {moduleLabel(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground sm:ms-auto">
              {filtered.length} {t("audit.rows")}
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState message={t("audit.noMatch")} />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
              <Table className="text-sm">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-48 text-start font-semibold">
                      {t("common.date")}
                    </TableHead>
                    <TableHead className="w-40 text-start font-semibold">
                      {t("audit.user")}
                    </TableHead>
                    <TableHead className="w-56 text-start font-semibold">
                      {t("audit.action")}
                    </TableHead>
                    <TableHead className="w-32 text-start font-semibold">
                      {t("audit.module")}
                    </TableHead>
                    <TableHead className="w-56 whitespace-nowrap text-start font-semibold">
                      {t("audit.entity")}
                    </TableHead>
                    <TableHead className="min-w-56 whitespace-nowrap text-start font-semibold">
                      {t("audit.reason")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((row) => (
                    <TableRow key={row.id} className="transition-colors hover:bg-muted/40">
                      <TableCell className="whitespace-nowrap align-middle text-start tabular-nums text-muted-foreground">
                        {formatDateTime(row.created_at, lang)}
                      </TableCell>
                      <TableCell className="align-middle text-start font-medium">
                        {userLabel(row)}
                      </TableCell>
                      <TableCell className="align-middle text-start">
                        <Badge variant={toneOf(row.action)} className="whitespace-nowrap">
                          {actionLabel(row.action)}
                        </Badge>
                      </TableCell>
                      <TableCell className="align-middle text-start text-muted-foreground">
                        {moduleLabel(row.module)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap align-middle text-start font-mono text-xs text-muted-foreground">
                        {entityLabel(row.entity_type, row.entity_id)}
                      </TableCell>
                      <TableCell className="min-w-56 align-middle text-start text-muted-foreground">
                        {row.reason ?? changeSummary(row.new_values, lang === "ar") ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {rows.length >= limit && (
            <div className="mt-3 flex justify-center">
              <Button variant="outline" disabled={isFetching} onClick={() => setLimit((n) => n + 500)}>
                {lang === "ar" ? `اعرض أقدم (معروض آخر ${rows.length.toLocaleString("ar-EG")} حركة)` : `Show older (showing latest ${rows.length})`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A permission switch says nothing in "reason": show which permission went on or off instead. */
function changeSummary(values: unknown, ar: boolean): string | null {
  if (!values || typeof values !== "object") return null;
  const { permission, enabled } = values as { permission?: unknown; enabled?: unknown };
  if (typeof permission === "string" && typeof enabled === "boolean") {
    return `${permission} → ${enabled ? (ar ? "اتفعلت" : "on") : ar ? "اتقفلت" : "off"}`;
  }
  return null;
}

