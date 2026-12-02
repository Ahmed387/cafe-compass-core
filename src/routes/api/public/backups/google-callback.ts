import { createFileRoute } from "@tanstack/react-router";

/**
 * Google sends the browser back here after the super admin picks an account
 * for backups. The one-time state proves the request started in Settings; the
 * code is exchanged for a refresh token that only the service role can read.
 */
const STATE_TTL_MS = 15 * 60 * 1000;

function back(origin: string, result: string) {
  return Response.redirect(`${origin}/settings?google_backup=${encodeURIComponent(result)}`, 302);
}

export const Route = createFileRoute("/api/public/backups/google-callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const origin = url.origin;
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (url.searchParams.get("error")) return back(origin, "cancelled");
        if (!code || !state) return back(origin, "failed");

        const { googleClient, GOOGLE_CALLBACK_PATH } = await import("@/lib/google-drive.server");
        const client = googleClient();
        if (!client) return back(origin, "not_configured");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: row } = await supabaseAdmin
          .from("backup_oauth_states" as never)
          .delete()
          .eq("state", state)
          .select("company_id, profile_id, created_at")
          .maybeSingle();
        const saved = row as {
          company_id: string;
          profile_id: string | null;
          created_at: string;
        } | null;
        if (!saved || Date.now() - new Date(saved.created_at).getTime() > STATE_TTL_MS) {
          return back(origin, "expired");
        }

        const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: client.id,
            client_secret: client.secret,
            redirect_uri: `${origin}${GOOGLE_CALLBACK_PATH}`,
            grant_type: "authorization_code",
          }),
        });
        const tokens = (await tokenResponse.json()) as {
          access_token?: string;
          refresh_token?: string;
          scope?: string;
        };
        if (!tokenResponse.ok || !tokens.access_token || !tokens.refresh_token) {
          console.error("Google token exchange failed:", tokenResponse.status);
          return back(origin, "failed");
        }
        if (!tokens.scope?.includes("drive.file")) return back(origin, "no_drive");

        const infoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
        });
        const info = (await infoResponse.json()) as { email?: string };
        if (!info.email) return back(origin, "failed");

        const { data: existing } = await supabaseAdmin
          .from("backup_google_accounts" as never)
          .select("priority")
          .eq("company_id", saved.company_id)
          .order("priority", { ascending: false })
          .limit(1);
        const next = ((existing as { priority: number }[] | null)?.[0]?.priority ?? 0) + 1;

        const { error } = await supabaseAdmin.from("backup_google_accounts" as never).upsert(
          {
            company_id: saved.company_id,
            email: info.email.toLowerCase(),
            refresh_token: tokens.refresh_token,
            priority: next,
            last_error: null,
            created_by: saved.profile_id,
          } as never,
          { onConflict: "company_id,email", ignoreDuplicates: false },
        );
        if (error) {
          console.error("Saving Google account failed:", error.message);
          return back(origin, "failed");
        }
        return back(origin, "linked");
      },
    },
  },
});
