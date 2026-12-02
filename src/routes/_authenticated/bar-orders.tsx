import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, ConciergeBell } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  markRoundServed,
  minutesSince,
  pendingRounds,
  type SessionLine,
  type TableSession,
} from "@/lib/floor";
import { friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/bar-orders")({
  head: () => ({ meta: [{ title: "Bar orders — 20s Coffee" }] }),
  component: BarOrdersPage,
});

// The table is new; the generated database types catch up on the next type generation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sessionsTable = (): any =>
  (supabase as unknown as { from: (t: string) => unknown }).from("table_sessions");

/**
 * The bar's list: every round a table ordered that hasn't reached it yet, oldest first.
 * One tap on "تم التسليم" marks it delivered; the hall shows the waiter bringing the tray.
 */
function BarOrdersPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { can, currentBranchId } = useAuth();
  const queryClient = useQueryClient();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);
  const canView = can("pos.view");

  const sessions = useQuery({
    queryKey: ["table-sessions", "bar", currentBranchId],
    queryFn: async () => {
      const { data, error } = await sessionsTable()
        .select("id, table_label, status, guests, lines, rounds, opened_at, updated_at")
        .eq("branch_id", currentBranchId!)
        .eq("status", "open")
        .order("updated_at");
      if (error) throw error;
      return (data ?? []) as unknown as TableSession[];
    },
    enabled: canView && Boolean(currentBranchId),
    refetchInterval: 5000,
  });

  const deliver = useMutation({
    mutationFn: async ({ id, round }: { id: string; round: number }) => {
      // Read fresh lines first: the cashier may have added a round a second ago.
      const { data, error: readError } = await sessionsTable()
        .select("lines")
        .eq("id", id)
        .maybeSingle();
      if (readError) throw readError;
      const lines = ((data as { lines?: SessionLine[] } | null)?.lines ?? []) as SessionLine[];
      const { error } = await sessionsTable()
        .update({ lines: markRoundServed(lines, round) } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["table-sessions"] });
      toast.success(ar ? "تم التسليم ✓" : "Delivered ✓");
    },
    onError: (e) => toast.error(friendlyError(e, lang)),
  });

  if (!canView)
    return <NoPermission message={ar ? "مش مسموح لك تشوف الطلبات." : "You cannot view orders."} />;

  const queue = (sessions.data ?? [])
    .flatMap((s) =>
      pendingRounds(s.lines ?? []).map((r) => ({ session: s, round: r.round, lines: r.lines })),
    )
    .sort((a, b) => (a.session.updated_at ?? "").localeCompare(b.session.updated_at ?? ""));

  return (
    <div className="space-y-4">
      <PageHeader
        title={ar ? "طلبات البار" : "Bar orders"}
        description={
          ar
            ? `${queue.length} طلب مستني يتسلّم للترابيزة`
            : `${queue.length} orders waiting to be delivered`
        }
        icon={ConciergeBell}
      />

      {queue.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
          {ar ? "مفيش طلبات مستنية 👌" : "Nothing waiting 👌"}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {queue.map(({ session, round, lines }) => {
            const waited = minutesSince(session.updated_at ?? session.opened_at, now);
            return (
              <article
                key={`${session.id}-${round}`}
                className={`flex flex-col rounded-2xl border-2 bg-card p-4 shadow-sm ${waited >= 10 ? "border-red-400" : "border-amber-300"}`}
              >
                <header className="mb-3 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-black">
                    {ar ? "ترابيزة" : "Table"} {session.table_label}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {round > 1 ? (ar ? `طلب رقم ${round} · ` : `round ${round} · `) : ""}
                    {ar ? `من ${waited} د` : `${waited} min ago`}
                  </span>
                </header>
                <ul className="mb-4 flex-1 space-y-1.5">
                  {lines.map((l) => (
                    <li key={l.key} className="flex gap-2 text-base">
                      <b className="min-w-7 text-amber-700">{l.quantity}×</b>
                      <span>
                        {l.product_name}
                        {l.size_name ? ` (${l.size_name})` : ""}
                        {l.modifiers.length > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            + {l.modifiers.map((m) => m.name).join("، ")}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                <Button
                  size="lg"
                  icon={CheckCircle2}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  disabled={deliver.isPending}
                  onClick={() => deliver.mutate({ id: session.id, round })}
                >
                  {ar ? "تم التسليم" : "Delivered"}
                </Button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
