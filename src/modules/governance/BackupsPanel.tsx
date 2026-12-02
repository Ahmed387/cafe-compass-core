import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowUp,
  CloudUpload,
  ExternalLink,
  HardDriveDownload,
  Loader2,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import {
  deleteBackup,
  downloadSnapshot,
  fetchBackupPayload,
  runBackupNow,
  startGoogleBackupLink,
} from "@/lib/backup.functions";
import { downloadJson, stampedName } from "@/lib/csv";
import { formatDateTime, friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type GoogleAccountRow = {
  id: string;
  email: string;
  priority: number;
  last_error: string | null;
  created_at: string;
};

type LinkResult = { ok: boolean; ar: string; en: string };
const LINK_FAILED: LinkResult = {
  ok: false,
  ar: "ربط حساب Google فشل، جرّب تاني.",
  en: "Linking the Google account failed.",
};
const LINK_RESULTS: Record<string, LinkResult | undefined> = {
  linked: {
    ok: true,
    ar: "اتربط حساب Google، والنسخ الجاية هتتحفظ على Drive بتاعه.",
    en: "Google account linked.",
  },
  cancelled: { ok: false, ar: "اتلغى ربط حساب Google.", en: "Google linking was cancelled." },
  expired: {
    ok: false,
    ar: "اللينك خلص وقته، جرّب تربط تاني.",
    en: "The link expired, try again.",
  },
  no_drive: {
    ok: false,
    ar: "لازم توافق على صلاحية Google Drive عشان النسخ تترفع.",
    en: "Drive permission is required.",
  },
  not_configured: {
    ok: false,
    ar: "ربط Google لسه مش متظبط على السيرفر.",
    en: "Google sign-in is not set up yet.",
  },
  failed: LINK_FAILED,
};

type BackupRow = {
  id: string;
  status: string;
  file_name: string | null;
  file_size_bytes: number | null;
  drive_file_id: string | null;
  drive_link: string | null;
  drive_folder_id: string | null;
  error_message: string | null;
  created_at: string;
};

const RESTORE_TEXT = "RESTORE-20S";

function sizeLabel(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Super-admin overview of automated backups plus a manual trigger. */
// Google Drive backups are switched off for now (Ahmed, 2026-12-02): backups
// stay in Supabase Storage and only the latest good copy is kept.
const GOOGLE_BACKUPS_ENABLED = false;

export function BackupsPanel() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const runBackup = useServerFn(runBackupNow);
  const getSnapshot = useServerFn(downloadSnapshot);
  const removeBackup = useServerFn(deleteBackup);
  const getPayload = useServerFn(fetchBackupPayload);
  const startLink = useServerFn(startGoogleBackupLink);
  const [pendingDelete, setPendingDelete] = useState<BackupRow | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreConfirm, setRestoreConfirm] = useState("");
  const [restoreName, setRestoreName] = useState("");
  const [restorePayload, setRestorePayload] = useState<Record<string, Json> | null>(null);

  const isSuperAdmin = useQuery({
    queryKey: ["is-super-admin"],
    enabled: Boolean(me),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_super_admin");
      if (error) throw error;
      return Boolean(data);
    },
  });

  const history = useQuery({
    queryKey: ["backup-history"],
    enabled: isSuperAdmin.data === true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("backup_history")
        .select(
          "id, status, file_name, file_size_bytes, drive_file_id, drive_link, drive_folder_id, error_message, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as BackupRow[];
    },
  });

  const googleAccounts = useQuery({
    queryKey: ["backup-google-accounts"],
    enabled: GOOGLE_BACKUPS_ENABLED && isSuperAdmin.data === true,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_backup_google_accounts" as never);
      if (error) throw error;
      return (data ?? []) as GoogleAccountRow[];
    },
  });

  // Google sends the browser back to /settings?google_backup=<result>.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("google_backup");
    if (!result) return;
    const info = LINK_RESULTS[result] ?? LINK_FAILED;
    if (info.ok) toast.success(ar ? info.ar : info.en);
    else toast.error(ar ? info.ar : info.en);
    params.delete("google_backup");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    queryClient.invalidateQueries({ queryKey: ["backup-google-accounts"] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const linkGoogle = useMutation({
    mutationFn: async () => startLink({ data: { origin: window.location.origin } }),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : friendlyError(error, lang)),
  });

  const unlinkGoogle = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc(
        "remove_backup_google_account" as never,
        { _id: id } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backup-google-accounts"] });
      toast.success(ar ? "اتشال الحساب من قايمة النسخ الاحتياطي." : "Account removed.");
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const moveGoogle = useMutation({
    mutationFn: async ({ id, direction }: { id: string; direction: number }) => {
      const { error } = await supabase.rpc(
        "move_backup_google_account" as never,
        { _id: id, _direction: direction } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["backup-google-accounts"] }),
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const run = useMutation({
    mutationFn: async () => runBackup({ data: undefined }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["backup-history"] });
      if (result.status === "success") {
        const onDrive = result.note && result.note !== "storage";
        toast.success(
          ar
            ? onDrive
              ? `تم حفظ ${result.file_name} على Google Drive (${result.note}).`
              : `تم حفظ ${result.file_name} في مخزن النسخ الاحتياطية.`
            : onDrive
              ? `Saved ${result.file_name} to Google Drive (${result.note}).`
              : `Saved ${result.file_name} to backup storage.`,
        );
      } else {
        toast.error(result.error_message ?? (ar ? "فشل إنشاء النسخة." : "Backup failed."));
      }
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const snapshot = useMutation({
    mutationFn: async () => getSnapshot({ data: undefined }),
    onSuccess: (data) => {
      downloadJson(data, stampedName("financial-snapshot", "json"));
      toast.success(ar ? "تم تنزيل النسخة." : "Snapshot downloaded.");
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => removeBackup({ data: { id } }),
    onSuccess: () => {
      setPendingDelete(null);
      queryClient.invalidateQueries({ queryKey: ["backup-history"] });
      toast.success(ar ? "تم حذف النسخة الاحتياطية بنجاح" : "Backup deleted successfully");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : friendlyError(error, lang)),
  });

  const restore = useMutation({
    mutationFn: async () => {
      if (!restorePayload) throw new Error(ar ? "اختار ملف نسخة أولاً." : "Pick a snapshot first.");
      const { data, error } = await supabase.rpc("restore_backup_snapshot", {
        p_payload: restorePayload,
        p_confirm: RESTORE_TEXT,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      setRestoreOpen(false);
      setRestoreConfirm("");
      setRestorePayload(null);
      setRestoreName("");
      queryClient.invalidateQueries();
      toast.success(ar ? "تمت استعادة النسخة بنجاح." : "Snapshot restored successfully.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : friendlyError(error, lang)),
  });

  const pullFromDrive = useMutation({
    mutationFn: async (row: BackupRow) => {
      const result = await getPayload({ data: { id: row.id } });
      if (!result.url) return { file_name: result.file_name, payload: result.payload! };
      const response = await fetch(result.url);
      if (!response.ok || !response.body) throw new Error(`Download failed [${response.status}]`);
      const text = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).text();
      return { file_name: result.file_name, payload: JSON.parse(text) as Record<string, Json> };
    },
    onSuccess: (result) => {
      setRestorePayload(result.payload);
      setRestoreName(result.file_name ?? "");
      toast.success(ar ? "تم تحميل النسخة." : "Snapshot loaded.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : friendlyError(error, lang)),
  });

  async function readLocalFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, Json>;
      setRestorePayload(parsed);
      setRestoreName(file.name);
    } catch {
      toast.error(ar ? "الملف مش JSON صحيح." : "That file is not valid JSON.");
    }
  }

  if (isSuperAdmin.data !== true) return null;

  const last = history.data?.[0];

  return (
    <Card className="mt-4 animate-fade-in">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-base">{ar ? "النسخ الاحتياطي" : "Backups"}</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={snapshot.isPending}
            onClick={() => snapshot.mutate()}
          >
            <HardDriveDownload className="h-4 w-4" />
            {ar ? "تنزيل نسخة JSON" : "Download JSON"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 border-destructive/40 text-destructive transition-all duration-200 hover:bg-destructive/10"
            onClick={() => setRestoreOpen(true)}
          >
            <RotateCcw className="h-4 w-4" />
            {ar ? "استعادة نسخة احتياطية" : "Restore backup"}
          </Button>
          <Button size="sm" className="gap-2" disabled={run.isPending} onClick={() => run.mutate()}>
            <CloudUpload className="h-4 w-4" />
            {run.isPending
              ? ar
                ? "جارٍ العمل..."
                : "Running..."
              : ar
                ? "تشغيل نسخة احتياطية الآن"
                : "Run backup now"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {ar
            ? "كل ليلة بتتعمل نسخة جديدة وبتتحفظ في Supabase. أول ما النسخة الجديدة تترفع وتتأكد إنها سليمة وكاملة، النسخة اللي قبلها بتتمسح. لو النسخة الجديدة فشلت، القديمة بتفضل زي ما هي."
            : "A new backup is saved to Supabase every night. Once it is uploaded and checked complete, the previous copy is deleted. If a backup fails, the previous copy is kept."}
        </p>
        {GOOGLE_BACKUPS_ENABLED && (
          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium">
                  {ar ? "حسابات Google للنسخ الاحتياطي" : "Google accounts for backups"}
                </div>
                <p className="text-xs text-muted-foreground">
                  {ar
                    ? "كل ليلة النسخة بتتحفظ على Google Drive بتاع أول حساب فيه مساحة، بالترتيب ده. لو مفيش ولا حساب فيه مساحة، بتتحفظ في Supabase. والنسخ اللي عدى عليها أكتر من 5 أيام بتتمسح لوحدها."
                    : "Each night the backup goes to the first account below with room. If none has room it is kept in Supabase. Copies older than 5 days are deleted."}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="gap-2"
                disabled={linkGoogle.isPending}
                onClick={() => linkGoogle.mutate()}
              >
                {linkGoogle.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {ar ? "ربط حساب Google" : "Link a Google account"}
              </Button>
            </div>
            {(googleAccounts.data?.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">
                {ar ? "مفيش حساب Google متربط لسه." : "No Google account linked yet."}
              </p>
            ) : (
              <div className="space-y-1">
                {googleAccounts.data!.map((acc, index, all) => (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center gap-2 rounded-md bg-muted/30 px-2 py-1.5 text-sm"
                  >
                    <Badge variant="outline">
                      {(index + 1).toLocaleString(ar ? "ar-EG" : "en-US")}
                    </Badge>
                    <span className="font-mono text-xs">{acc.email}</span>
                    {acc.last_error && (
                      <span className="w-full text-xs text-destructive sm:order-last">
                        {acc.last_error}
                      </span>
                    )}
                    <div className="ms-auto flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label={ar ? "لفوق" : "Move up"}
                        disabled={index === 0 || moveGoogle.isPending}
                        onClick={() => moveGoogle.mutate({ id: acc.id, direction: -1 })}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label={ar ? "لتحت" : "Move down"}
                        disabled={index === all.length - 1 || moveGoogle.isPending}
                        onClick={() => moveGoogle.mutate({ id: acc.id, direction: 1 })}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        aria-label={ar ? "شيل الحساب" : "Remove account"}
                        disabled={unlinkGoogle.isPending}
                        onClick={() => unlinkGoogle.mutate(acc.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3">
          <span className="text-sm text-muted-foreground">{ar ? "آخر نسخة:" : "Last backup:"}</span>
          <span className="text-sm font-medium">
            {last ? formatDateTime(last.created_at, lang) : ar ? "لا يوجد" : "None yet"}
          </span>
          {last && (
            <Badge variant={last.status === "success" ? "default" : "destructive"}>
              {last.status === "success" ? (ar ? "ناجحة" : "Success") : ar ? "فاشلة" : "Failed"}
            </Badge>
          )}
          {last?.file_name && <span className="font-mono text-xs">{last.file_name}</span>}
          {last?.file_size_bytes ? (
            <span className="text-xs text-muted-foreground">{sizeLabel(last.file_size_bytes)}</span>
          ) : null}
          {last?.drive_file_id && (
            <Badge variant="outline">
              {last.drive_file_id.startsWith("storage:")
                ? ar
                  ? "محفوظة في Supabase"
                  : "In Supabase Storage"
                : ar
                  ? "على جوجل درايف"
                  : "On Google Drive"}
            </Badge>
          )}
          {last?.drive_link && (
            <a
              href={last.drive_link}

              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-3 w-3" />
              {ar ? "فتح الملف" : "Open file"}
            </a>
          )}
          {last?.drive_folder_id && (
            <a
              href={`https://drive.google.com/drive/folders/${last.drive_folder_id}`}

              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-3 w-3" />
              {ar ? "مجلد 20s" : "20s folder"}
            </a>
          )}
        </div>

        {(history.data?.length ?? 0) > 0 && (
          <div className="space-y-2">
            {history.data!.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-xs transition-colors hover:bg-muted/60"
              >
                {row.drive_link ? (
                  <a
                    href={row.drive_link}

                    rel="noreferrer"
                    className="font-mono text-primary hover:underline"
                  >
                    {row.file_name ?? "—"}
                  </a>
                ) : (
                  <span className="font-mono">{row.file_name ?? "—"}</span>
                )}
                <span className="text-muted-foreground">
                  {formatDateTime(row.created_at, lang)}
                </span>
                <span className="text-muted-foreground">{sizeLabel(row.file_size_bytes)}</span>
                <Badge
                  variant={row.status === "success" ? "secondary" : "destructive"}
                  className="text-[10px]"
                >
                  {row.status === "success"
                    ? ar
                      ? "ناجحة"
                      : "Success"
                    : row.status === "failed"
                      ? ar
                        ? "فاشلة"
                        : "Failed"
                      : row.status}
                </Badge>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={ar ? "حذف النسخة" : "Delete backup"}
                  className="h-7 w-7 text-destructive transition-all duration-200 hover:bg-destructive/10"
                  onClick={() => setPendingDelete(row)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
                {row.error_message && (
                  <span className="w-full text-muted-foreground">{row.error_message}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(next) => {
          if (!next) setPendingDelete(null);
        }}
      >
        <DialogContent className="transition-all duration-200">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {ar
                ? "هل أنت متأكد من حذف هذه النسخة الاحتياطية نهائياً؟"
                : "Delete this backup permanently?"}
            </DialogTitle>
          </DialogHeader>
          <p className="font-mono text-xs text-muted-foreground">
            {pendingDelete?.file_name ?? "—"}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              variant="destructive"
              className="gap-2 transition-all duration-200"
              disabled={remove.isPending}
              onClick={() => pendingDelete && remove.mutate(pendingDelete.id)}
            >
              <Trash2 className="h-4 w-4" />
              {remove.isPending ? (ar ? "جارٍ الحذف..." : "Deleting...") : ar ? "حذف" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={restoreOpen}
        onOpenChange={(next) => {
          setRestoreOpen(next);
          if (!next) {
            setRestoreConfirm("");
            setRestorePayload(null);
            setRestoreName("");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto transition-all duration-200">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {ar ? "استعادة نسخة احتياطية" : "Restore a backup"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
              {ar
                ? "الاستعادة ستقوم باستبدال البيانات الحالية بالبيانات الموجودة في الملف."
                : "Restoring replaces current data with the data inside the file."}
            </p>

            <div className="grid gap-2">
              <Label htmlFor="restore-file">
                {ar ? "ملف نسخة احتياطية (JSON)" : "Backup file (JSON)"}
              </Label>
              <Input
                id="restore-file"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void readLocalFile(file);
                }}
              />
            </div>

            {(history.data?.filter((row) => row.drive_file_id).length ?? 0) > 0 && (
              <div className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {ar ? "أو اختار نسخة محفوظة:" : "Or pick a stored snapshot:"}
                </span>
                <div className="space-y-1">
                  {history
                    .data!.filter((row) => row.drive_file_id)
                    .map((row) => (
                      <Button
                        key={row.id}
                        variant="outline"
                        size="sm"
                        className="w-full justify-between gap-2 font-mono text-xs transition-all duration-200"
                        disabled={pullFromDrive.isPending}
                        onClick={() => pullFromDrive.mutate(row)}
                      >
                        <span className="truncate">{row.file_name ?? "—"}</span>
                        <span className="text-muted-foreground">
                          {formatDateTime(row.created_at, lang)}
                        </span>
                      </Button>
                    ))}
                </div>
              </div>
            )}

            {restorePayload && (
              <p className="rounded-md border border-border bg-muted/40 p-2 text-xs">
                {ar ? "النسخة المختارة: " : "Selected snapshot: "}
                <span className="font-mono">{restoreName || "—"}</span>
              </p>
            )}

            <div className="grid gap-2">
              <Label htmlFor="restore-confirm">
                {ar ? `اكتب ${RESTORE_TEXT} للتأكيد` : `Type ${RESTORE_TEXT} to confirm`}
              </Label>
              <Input
                id="restore-confirm"
                value={restoreConfirm}
                autoComplete="off"
                placeholder={RESTORE_TEXT}
                onChange={(event) => setRestoreConfirm(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestoreOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              variant="destructive"
              className="gap-2 transition-all duration-200"
              disabled={restoreConfirm !== RESTORE_TEXT || !restorePayload || restore.isPending}
              onClick={() => restore.mutate()}
            >
              {restore.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {ar ? "جارٍ الاستعادة..." : "Restoring..."}
                </>
              ) : (
                <>
                  <RotateCcw className="h-4 w-4" />
                  {ar ? "استعادة الآن" : "Restore now"}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
