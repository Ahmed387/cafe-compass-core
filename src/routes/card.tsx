import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

/**
 * The customer QR (a sticker at the counter, separate from the menu QR) opens this page.
 * The customer types their mobile and first name: a new number is registered, a known one
 * opens its card only when the first name matches. The card itself lives at /c/<barcode>.
 */
export const Route = createFileRoute("/card")({
  head: () => ({
    meta: [
      { title: "كارتي — 20s Coffee" },
      { name: "description", content: "اعرف رصيدك ونقاطك في 20s Coffee." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CustomerLoginPage,
});

const SAVED = "20s-my-card";
const ERRORS: Record<string, string> = {
  bad_phone: "اكتب رقم موبايل مصري صحيح، زي 01012345678.",
  bad_name: "اكتب اسمك الأول (حرفين على الأقل).",
  name_mismatch: "الرقم ده متسجل باسم تاني. اكتب اسمك الأول زي ما قلته للكاشير، أو اسأل الكاشير.",
  too_many: "محاولات كتير. استنى شوية وجرّب تاني.",
  inactive: "الحساب ده موقوف. اسأل الكاشير.",
};

function CustomerLoginPage() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    try {
      setSaved(localStorage.getItem(SAVED));
    } catch {
      setSaved(null);
    }
  }, []);

  const open = (barcode: string) => navigate({ to: "/c/$barcode", params: { barcode } });

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc("customer_self_card" as never, { _phone: phone, _name: name } as never);
    setBusy(false);
    if (rpcError) {
      setError("حصلت مشكلة في الاتصال، جرّب تاني.");
      return;
    }
    const res = data as unknown as { ok: boolean; error?: string; barcode?: string; created?: boolean };
    if (!res?.ok || !res.barcode) {
      setError(ERRORS[res?.error ?? ""] ?? "مش قادرين نفتح الكارت دلوقتي.");
      return;
    }
    try {
      localStorage.setItem(SAVED, res.barcode);
    } catch {
      /* private mode: the card still opens */
    }
    open(res.barcode);
  };

  return (
    <main dir="rtl" className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <Card>
        <CardHeader className="text-center">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">20s Specialty Coffee</p>
          <CardTitle className="text-2xl">كارتي</CardTitle>
          <p className="text-sm text-muted-foreground">اعرف رصيد الكاش باك ونقاطك. أول مرة؟ هنسجّلك على طول.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {saved && (
            <Button className="w-full" variant="secondary" onClick={() => open(saved)}>
              افتح كارتي المحفوظ
            </Button>
          )}
          <div className="space-y-1">
            <Label htmlFor="card-phone">رقم الموبايل</Label>
            <Input id="card-phone" type="tel" inputMode="tel" dir="ltr" placeholder="01012345678" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="card-name">اسمك الأول</Label>
            <Input id="card-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: منى" />
          </div>
          {error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={busy || phone.trim().length < 10 || name.trim().length < 2} onClick={submit}>
            {busy ? "…" : "افتح كارتي"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            بعد كده قول رقمك للكاشير مع كل طلب عشان رصيدك ونقاطك يتحسبوا.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
