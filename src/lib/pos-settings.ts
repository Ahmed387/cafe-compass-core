import { supabase } from "@/integrations/supabase/client";

/** Owner settings the cashier screens need (table names, Royal points). Cashiers can't read app_settings directly. */
export type PosSettings = { floor_tables: unknown; visit_rewards: unknown };

export async function fetchPosSettings(): Promise<PosSettings> {
  // The function is new; the generated types catch up on the next type generation.
  const { data, error } = await (
    supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: Error | null }>
  )("pos_settings");
  if (error) throw error;
  return (data ?? { floor_tables: null, visit_rewards: null }) as PosSettings;
}
