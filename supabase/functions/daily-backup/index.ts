// Daily backup: builds a gzipped JSON snapshot of every company and saves it to
// the private `backups` Storage bucket, recorded in backup_history.
// Keep only the latest good copy (Ahmed, 2026-12-02): once a new file is
// uploaded AND read back intact (same size, unzips, parses), every older backup
// of that company is deleted. If anything fails, the older copies stay.
// Scheduled by pg_cron (no auth, at most one run per 20 hours) and run on demand
// by the app's "backup now" button (service-role bearer, always runs).
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "backups";
const MIN_GAP_MS = 20 * 60 * 60 * 1000;

type Admin = ReturnType<typeof createClient>;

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

// Reads the uploaded file back and proves it is the whole snapshot.
async function verifyUpload(admin: Admin, path: string, gz: Uint8Array, jsonLength: number) {
  const { data, error } = await admin.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`verify: download failed (${error?.message ?? "empty"})`);
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength !== gz.byteLength) {
    throw new Error(`verify: size ${bytes.byteLength} != ${gz.byteLength}`);
  }
  const text = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).text();
  if (text.length !== jsonLength) throw new Error("verify: unzipped length differs");
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object") throw new Error("verify: not a snapshot");
}

// Deletes every backup of this company except the one just verified. Never throws.
async function keepOnlyLatest(admin: Admin, companyId: string, keepPath: string, keepId: string) {
  let removed = 0;
  try {
    const { data: files } = await admin.storage.from(BUCKET).list(companyId, { limit: 1000 });
    const old = (files ?? [])
      .map((f) => `${companyId}/${f.name}`)
      .filter((p) => p !== keepPath && !p.split("/").pop()!.startsWith("."));
    if (old.length) {
      const { error } = await admin.storage.from(BUCKET).remove(old);
      if (error) throw new Error(error.message);
      removed = old.length;
    }
    await admin.from("backup_history").delete().eq("company_id", companyId).neq("id", keepId);
  } catch (e) {
    console.error("Backup cleanup failed:", e instanceof Error ? e.message : String(e));
  }
  return removed;
}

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
    const path = `${companyId}/${name}`;
    let uploaded = false;
    try {
      const { data, error: snapError } = await admin.rpc("company_financial_snapshot", {
        _company_id: companyId,
      });
      if (snapError) throw new Error(snapError.message);
      if (!data) throw new Error("snapshot is empty");
      const json = JSON.stringify(data);
      const gz = await gzip(json);
      const { error: upError } = await admin.storage
        .from(BUCKET)
        .upload(path, gz, { contentType: "application/gzip", upsert: false });
      if (upError) throw new Error(upError.message);
      uploaded = true;
      await verifyUpload(admin, path, gz, json.length);

      const { data: row, error: histError } = await admin
        .from("backup_history")
        .insert({
          company_id: companyId,
          status: "success",
          file_name: name,
          file_size_bytes: gz.byteLength,
          drive_file_id: `storage:${path}`,
        })
        .select("id")
        .single();
      if (histError || !row) throw new Error(`history: ${histError?.message ?? "no row"}`);

      const removed = await keepOnlyLatest(admin, companyId, path, (row as { id: string }).id);
      results.push({ companyId, file: name, bytes: gz.byteLength, removed });
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      // A copy that failed its check must not be mistaken for a good one.
      if (uploaded) await admin.storage.from(BUCKET).remove([path]);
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
