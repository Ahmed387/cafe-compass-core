// Daily backup: builds a gzipped JSON snapshot of every company and saves it to
// Google Drive: the first linked Google account (Settings → Backups) that has
// room gets it. When no account is linked or none has room, the snapshot goes
// to the private `backups` Storage bucket instead. Every run is recorded in
// backup_history, and copies older than 5 days are deleted (Ahmed, 2026-12-02).
// Scheduled by pg_cron (no auth, at most one run per 20 hours) and run on demand
// by the app's "backup now" button (service-role bearer, always runs).
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "backups";
const DRIVE_FOLDER = "20s Backups";
const MIN_GAP_MS = 20 * 60 * 60 * 1000;
const KEEP_MS = 5 * 24 * 60 * 60 * 1000;

type Admin = ReturnType<typeof createClient>;
type GoogleAccount = { id: string; email: string; refresh_token: string; folder_id: string | null };
type Saved = { drive_file_id: string; drive_link: string | null; drive_folder_id: string | null; where: string };

function fileName(prefix: string, date = new Date()) {
  const iso = date.toISOString();
  return `${prefix}_${iso.slice(0, 10)}_${iso.slice(11, 19).replace(/:/g, "")}.json.gz`;
}

async function gzip(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// A forced run needs a service-role key (legacy JWT or sb_secret_). Rather than
// compare strings with whichever form this runtime holds, ask Auth's admin API.
async function isServiceKey(token: string) {
  if (!token) return false;
  const probe = createClient(Deno.env.get("SUPABASE_URL")!, token, { auth: { persistSession: false } });
  const { error } = await probe.auth.admin.listUsers({ page: 1, perPage: 1 });
  return !error;
}

// ---------------------------------------------------------------- Google Drive

async function googleToken(refreshToken: string) {
  const id = Deno.env.get("GOOGLE_CLIENT_ID");
  const secret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = (await response.json()) as { access_token?: string; error_description?: string; error?: string };
  if (!response.ok || !body.access_token) {
    throw new Error(`Google sign-in expired, link the account again (${body.error_description ?? body.error ?? response.status})`);
  }
  return body.access_token;
}

async function driveJson(token: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google Drive [${response.status}]: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

// Free bytes on the account (Drive, Gmail and Photos share it). null = no limit.
async function freeBytes(token: string): Promise<number | null> {
  const about = await driveJson(token, "https://www.googleapis.com/drive/v3/about?fields=storageQuota");
  const quota = about.storageQuota ?? {};
  if (!quota.limit) return null;
  return Number(quota.limit) - Number(quota.usage ?? 0);
}

async function ensureFolder(admin: Admin, token: string, account: GoogleAccount) {
  if (account.folder_id) {
    try {
      const f = await driveJson(
        token,
        `https://www.googleapis.com/drive/v3/files/${account.folder_id}?fields=id,trashed`,
      );
      if (f.id && !f.trashed) return f.id as string;
    } catch {
      // Folder deleted or unreachable: make a new one below.
    }
  }
  const created = await driveJson(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: DRIVE_FOLDER, mimeType: "application/vnd.google-apps.folder" }),
  });
  await admin.from("backup_google_accounts").update({ folder_id: created.id }).eq("id", account.id);
  return created.id as string;
}

async function uploadToDrive(token: string, folderId: string, name: string, gz: Uint8Array) {
  const boundary = `b${crypto.randomUUID().replace(/-/g, "")}`;
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: "application/gzip" });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: application/gzip\r\n\r\n`,
    gz,
    `\r\n--${boundary}--`,
  ]);
  return await driveJson(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body },
  );
}

// Tries each linked account in order; returns where the file went, or null.
async function saveToDrive(admin: Admin, companyId: string, name: string, gz: Uint8Array) {
  const { data } = await admin
    .from("backup_google_accounts")
    .select("id, email, refresh_token, folder_id")
    .eq("company_id", companyId)
    .order("priority")
    .order("created_at");
  const notes: string[] = [];
  for (const account of (data ?? []) as GoogleAccount[]) {
    try {
      const token = await googleToken(account.refresh_token);
      const free = await freeBytes(token);
      // Keep a margin: the account also holds the person's mail and photos.
      if (free !== null && free < gz.byteLength * 3 + 50 * 1024 * 1024) {
        throw new Error("No space left on this Google account");
      }
      const folderId = await ensureFolder(admin, token, account);
      const file = await uploadToDrive(token, folderId, name, gz);
      await admin.from("backup_google_accounts").update({ last_error: null }).eq("id", account.id);
      return {
        saved: {
          drive_file_id: `gdrive:${account.id}:${file.id}`,
          drive_link: file.webViewLink ?? null,
          drive_folder_id: folderId,
          where: account.email,
        } as Saved,
        notes,
      };
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      notes.push(`${account.email}: ${message}`);
      await admin.from("backup_google_accounts").update({ last_error: message }).eq("id", account.id);
    }
  }
  return { saved: null, notes };
}

// ------------------------------------------------------------------- cleanup

// Deletes this company's backups older than KEEP_MS: the file (Drive or
// Storage) and its history row. Runs only after a new backup succeeded, so a
// fresh copy always exists. Never throws.
async function pruneOld(admin: Admin, companyId: string) {
  const cutoff = new Date(Date.now() - KEEP_MS).toISOString();
  let removed = 0;
  try {
    const { data: old } = await admin
      .from("backup_history")
      .select("id, drive_file_id")
      .eq("company_id", companyId)
      .lt("created_at", cutoff);
    const tokens = new Map<string, string>();
    const storagePaths: string[] = [];
    for (const row of (old ?? []) as { id: string; drive_file_id: string | null }[]) {
      const ref = row.drive_file_id ?? "";
      if (ref.startsWith("storage:")) storagePaths.push(ref.slice("storage:".length));
      if (ref.startsWith("gdrive:")) {
        const [accountId, fileId] = ref.slice("gdrive:".length).split(":");
        try {
          if (!tokens.has(accountId)) {
            const { data: acc } = await admin
              .from("backup_google_accounts")
              .select("refresh_token")
              .eq("id", accountId)
              .maybeSingle();
            if (acc) tokens.set(accountId, await googleToken((acc as GoogleAccount).refresh_token));
          }
          const token = tokens.get(accountId);
          if (token) {
            await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` },
            });
          }
        } catch (e) {
          console.error("Drive cleanup failed:", e instanceof Error ? e.message : String(e));
        }
      }
      removed++;
    }
    // Also sweep Storage files that lost their history row.
    const { data: files } = await admin.storage.from(BUCKET).list(companyId, { limit: 1000 });
    for (const f of files ?? []) {
      if (f.created_at && f.created_at < cutoff && !f.name.startsWith(".")) {
        storagePaths.push(`${companyId}/${f.name}`);
      }
    }
    if (storagePaths.length) await admin.storage.from(BUCKET).remove([...new Set(storagePaths)]);
    await admin.from("backup_history").delete().eq("company_id", companyId).lt("created_at", cutoff);
  } catch (e) {
    console.error("Backup cleanup failed:", e instanceof Error ? e.message : String(e));
  }
  return removed;
}

// ---------------------------------------------------------------------- main

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
    auth: { persistSession: false },
  });
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const forced = bearer === serviceKey || (await isServiceKey(bearer));
  const body = forced ? ((await req.json().catch(() => ({}))) as { prefix?: string }) : {};
  const prefix = /^[A-Za-z0-9_-]{1,40}$/.test(body.prefix ?? "") ? body.prefix! : "20s_backup";

  const { data: companies, error } = await admin.from("companies").select("id");
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  const results = [];
  for (const { id: companyId } of companies ?? []) {
    if (!forced) {
      const { data: recent } = await admin
        .from("backup_history")
        .select("id")
        .eq("company_id", companyId)
        .eq("status", "success")
        .gte("created_at", new Date(Date.now() - MIN_GAP_MS).toISOString())
        .limit(1);
      if (recent?.length) {
        results.push({ companyId, skipped: true });
        continue;
      }
    }

    const name = fileName(prefix);
    try {
      const { data, error: snapError } = await admin.rpc("company_financial_snapshot", {
        _company_id: companyId,
      });
      if (snapError) throw new Error(snapError.message);
      const gz = await gzip(JSON.stringify(data));

      const drive = await saveToDrive(admin, companyId, name, gz);
      let saved = drive.saved;
      if (!saved) {
        const path = `${companyId}/${name}`;
        const { error: upError } = await admin.storage
          .from(BUCKET)
          .upload(path, gz, { contentType: "application/gzip", upsert: false });
        if (upError) throw new Error([...drive.notes, upError.message].join(" | "));
        saved = { drive_file_id: `storage:${path}`, drive_link: null, drive_folder_id: null, where: "storage" };
      }
      await admin.from("backup_history").insert({
        company_id: companyId,
        status: "success",
        file_name: name,
        file_size_bytes: gz.byteLength,
        drive_file_id: saved.drive_file_id,
        drive_link: saved.drive_link,
        drive_folder_id: saved.drive_folder_id,
        error_message: drive.notes.length ? drive.notes.join(" | ").slice(0, 500) : null,
      });
      const pruned = await pruneOld(admin, companyId);
      results.push({ companyId, file: name, bytes: gz.byteLength, where: saved.where, pruned });
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await admin.from("backup_history").insert({
        company_id: companyId,
        status: "failed",
        file_name: name,
        error_message: message,
      });
      results.push({ companyId, error: message });
    }
  }
  return Response.json({ ok: true, forced, results });
});
