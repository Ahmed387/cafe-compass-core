import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export type AppNotification = {
  id: string;
  title: string;
  body: string | null;
  severity: string;
  type: string;
  read_at: string | null;
  created_at: string;
  data: Record<string, unknown> | null;
};

export function useNotifications() {
  const { me } = useAuth();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notifications", me?.profile.id],
    enabled: Boolean(me),
    queryFn: async () => {
      // "Clear all" is stored per user as a time; only newer notifications are shown.
      // Until that migration is applied the read simply fails and nothing is hidden.
      const cleared = await supabase.from("notification_clears").select("cleared_at").maybeSingle();
      const clearedAt = cleared.error ? null : (cleared.data?.cleared_at ?? null);
      let query = supabase
        .from("notifications")
        .select("id, title, body, severity, type, read_at, created_at, data")
        .order("created_at", { ascending: false })
        .limit(30);
      if (clearedAt) query = query.gt("created_at", clearedAt);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as AppNotification[];
    },
  });

  // The same event can be stored twice (once for the owner, once for a
  // permission audience), so collapse identical entries before display.
  const seen = new Set<string>();
  const notifications = (data ?? []).filter((n) => {
    const key = `${n.type}|${n.title}|${n.created_at}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });

  const markAllRead = useMutation({
    mutationFn: async () => {
      const ids = notifications.filter((n) => !n.read_at).map((n) => n.id);
      if (!ids.length) return;
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const dismiss = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("notifications").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const clearAll = useMutation({
    mutationFn: async () => {
      // Clears everything up to now for this user only, not just the 30 rows on screen.
      const { error } = await supabase.rpc("clear_my_notifications");
      if (!error) return;
      // Older database without the function: delete what this user may delete, all of it.
      if (error.code !== "PGRST202" && error.code !== "42883") throw error;
      const { error: deleteError } = await supabase
        .from("notifications")
        .delete()
        .lte("created_at", new Date().toISOString());
      if (deleteError) throw deleteError;
    },
    onSuccess: invalidate,
  });

  return {
    notifications,
    unread: notifications.filter((n) => !n.read_at).length,
    markAllRead: () => markAllRead.mutate(),
    markRead: (id: string) => markRead.mutate(id),
    dismiss: (id: string) => dismiss.mutate(id),
    clearAll: () => clearAll.mutate(),
  };
}
