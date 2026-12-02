import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState, NoPermission, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { printMenuPoster, qrDataUrl } from "@/lib/labels";

export const Route = createFileRoute("/_authenticated/qr")({
  head: () => ({
    meta: [
      { title: "QR menu — 20s Coffee" },
      {
        name: "description",
        content: "Print the QR code that opens the public 20s Coffee menu for guests.",
      },
      { property: "og:title", content: "QR menu — 20s Coffee" },
      { property: "og:description", content: "QR menu poster for your café." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QrPage,
});

function QrPage() {
  const { t, lang } = useI18n();
  const ar = lang === "ar";
  const { can, me, currentBranchId } = useAuth();
  const company = me?.company ?? null;
  const branches = me?.branches ?? [];
  const [selectedBranch, setSelectedBranch] = useState<string>(currentBranchId ?? "");
  const [preview, setPreview] = useState<string>("");
  const [cardPreview, setCardPreview] = useState<string>("");

  const allowed = can("settings.view") || can("products.view");

  useEffect(() => {
    if (!selectedBranch && currentBranchId) setSelectedBranch(currentBranchId);
  }, [currentBranchId, selectedBranch]);

  const menuUrl =
    typeof window !== "undefined" && selectedBranch ? `${window.location.origin}/menu` : "";

  useEffect(() => {
    if (!menuUrl) return;
    let active = true;
    qrDataUrl(menuUrl)
      .then((url) => {
        if (active) setPreview(url);
      })
      .catch(() => setPreview(""));
    return () => {
      active = false;
    };
  }, [menuUrl]);


  // The customer QR (counter sticker): opens "كارتي", separate from the menu QR.
  const cardUrl = typeof window !== "undefined" ? `${window.location.origin}/card` : "";
  useEffect(() => {
    if (!cardUrl) return;
    let active = true;
    qrDataUrl(cardUrl)
      .then((url) => {
        if (active) setCardPreview(url);
      })
      .catch(() => setCardPreview(""));
    return () => {
      active = false;
    };
  }, [cardUrl]);

  if (!allowed) return <NoPermission message={t("common.noAccess")} />;

  const branchName = branches.find((b) => b.id === selectedBranch)?.name ?? "";

  const printCardPoster = async () => {
    try {
      const ok = await printMenuPoster({
        url: cardUrl,
        companyName: "20s SPECIALTY COFFEE",
        branchName: "كارتي · My card",
        headline: "اعرف رصيدك ونقاطك",
        hint: "اعمل سكان واكتب رقم موبايلك واسمك. أول مرة؟ هتتسجّل على طول.",
        lang: "ar",
      });
      if (!ok) toast.error(t("qr.popupBlocked"));
    } catch (error) {
      toast.error(friendlyError(error, lang));
    }
  };

  const printPoster = async () => {
    try {
      const ok = await printMenuPoster({
        url: menuUrl,
        companyName: "20s SPECIALTY COFFEE",
        branchName,
        headline: t("qr.posterHeadline"),
        hint: t("qr.posterHint"),
        lang,
      });
      if (!ok) toast.error(t("qr.popupBlocked"));
    } catch (error) {
      toast.error(friendlyError(error, lang));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t("qr.title")} description={t("qr.subtitle")} />

      <Card className="mx-auto w-full max-w-xl shadow-elegant">
        <CardHeader>
          <CardTitle>{t("qr.menuQr")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {branches.length > 1 && (
            <div className="space-y-2">
              <Label>{t("common.branch")}</Label>
              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger>
                  <SelectValue placeholder={t("common.branch")} />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {preview ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl bg-muted/40 p-6">
              <img src={preview} alt={t("qr.menuQr")} className="size-56 rounded-xl bg-card p-3 shadow-card" />
              <a
                href={menuUrl}
               
                rel="noreferrer"
                className="break-all text-xs text-primary underline"
              >
                {menuUrl}
              </a>
            </div>
          ) : (
            <EmptyState message={t("qr.selectBranch")} />
          )}

          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={printPoster} disabled={!menuUrl}>
              {t("qr.printPoster")}
            </Button>
            <Button
              variant="outline"
              disabled={!menuUrl}
              onClick={async () => {
                await navigator.clipboard?.writeText(menuUrl);
                toast.success(t("qr.linkCopied"));
              }}
            >
              {t("qr.copyLink")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="mx-auto w-full max-w-xl shadow-elegant">
        <CardHeader>
          <CardTitle>{ar ? "QR الزبون (كارتي)" : "Customer QR (my card)"}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {ar
              ? "ده غير QR المنيو. حطه على الكاونتر: الزبون يعمل سكان ويكتب رقمه واسمه، فيتسجّل أو يشوف رصيد الكاش باك والنقاط الملكية بتاعته."
              : "Not the menu QR. Put it at the counter: customers scan, type their number and name, and see their cashback and Royal points."}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {cardPreview && (
            <div className="flex flex-col items-center gap-4 rounded-2xl bg-muted/40 p-6">
              <img src={cardPreview} alt="QR" className="size-56 rounded-xl bg-card p-3 shadow-card" />
              <a href={cardUrl} rel="noreferrer" className="break-all text-xs text-primary underline">
                {cardUrl}
              </a>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={printCardPoster} disabled={!cardUrl}>
              {ar ? "طباعة QR الزبون" : "Print customer QR"}
            </Button>
            <Button
              variant="outline"
              disabled={!cardUrl}
              onClick={async () => {
                await navigator.clipboard?.writeText(cardUrl);
                toast.success(t("qr.linkCopied"));
              }}
            >
              {t("qr.copyLink")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
