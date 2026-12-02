/**
 * Google Drive backups (server only). Accounts are linked from Settings with
 * Google sign-in (scope: openid email drive.file); their refresh tokens live in
 * `backup_google_accounts`, readable by the service role only. A backup on
 * Drive is recorded in backup_history as drive_file_id = "gdrive:<accountId>:<fileId>".
 */

export const GDRIVE_PREFIX = "gdrive:";
export const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/drive.file";
export const GOOGLE_CALLBACK_PATH = "/api/public/backups/google-callback";

export function googleClient() {
  const id = process.env["GOOGLE_CLIENT_ID"];
  const secret = process.env["GOOGLE_CLIENT_SECRET"];
  if (!id || !secret) return null;
  return { id, secret };
}

export function parseGdriveId(value: string): { accountId: string; fileId: string } | null {
  if (!value.startsWith(GDRIVE_PREFIX)) return null;
  const [accountId, fileId] = value.slice(GDRIVE_PREFIX.length).split(":");
  return accountId && fileId ? { accountId, fileId } : null;
}

/** Fresh access token for a linked account. Throws with Google's message. */
export async function accessTokenFor(accountId: string): Promise<string> {
  const client = googleClient();
  if (!client)
    throw new Error("Google sign-in is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("backup_google_accounts" as never)
    .select("refresh_token")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const token = (data as { refresh_token?: string } | null)?.refresh_token;
  if (!token) throw new Error("This Google account is no longer linked.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      refresh_token: token,
      grant_type: "refresh_token",
    }),
  });
  const body = (await response.json()) as {
    access_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!response.ok || !body.access_token) {
    throw new Error(
      `Google sign-in expired: ${body.error_description ?? body.error ?? response.status}`,
    );
  }
  return body.access_token;
}

/** Downloads a gzipped backup from Drive and returns the parsed snapshot. */
export async function downloadFromDrive(accountId: string, fileId: string) {
  const token = await accessTokenFor(accountId);
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok || !response.body) throw new Error(`Drive download failed [${response.status}]`);
  const text = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).text();
  return JSON.parse(text) as Record<string, unknown>;
}

/** Deletes a backup file from Drive. Missing files count as deleted. */
export async function deleteFromDrive(accountId: string, fileId: string): Promise<boolean> {
  const token = await accessTokenFor(accountId);
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
  );
  return response.ok || response.status === 404;
}
