import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  baseLabels,
  FLOOR_SETTINGS_KEY,
  floorConfig,
  type FloorConfig,
  type FloorMode,
} from "@/lib/floor";
import { friendlyError } from "@/lib/format";

const MODES: Array<{ value: FloorMode; label: string; hint: string }> = [
  { value: "letters", label: "حروف (الافتراضي)", hint: "A، B، C…" },
  { value: "numbers", label: "أرقام", hint: "1، 2، 3…" },
  { value: "custom", label: "أسماء بإيدي", hint: "زي: جنينة 1، VIP، الشباك" },
];

/** The owner sets how many tables the café has and how they are named. One card, one save. */
export function FloorTablesCard() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const row = useQuery({
    queryKey: ["floor-settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("id, value")
        .eq("key", FLOOR_SETTINGS_KEY)
        .is("branch_id", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const [draft, setDraft] = useState<FloorConfig>(floorConfig(null));
  const [newName, setNewName] = useState("");
  useEffect(() => {
    if (row.isSuccess) setDraft(floorConfig(row.data?.value));
  }, [row.isSuccess, row.data]);

  const setMode = (mode: FloorMode) =>
    setDraft((d) =>
      mode === "custom"
        ? {
            mode,
            names: d.names.length ? d.names : baseLabels(d),
            count: d.names.length || d.count,
            space: d.space,
          }
        : {
            mode,
            names: d.names,
            count: d.mode === "custom" ? d.names.length || 20 : d.count,
            space: d.space,
          },
    );
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const names = [...d.names];
      const j = i + dir;
      if (j < 0 || j >= names.length) return d;
      [names[i], names[j]] = [names[j]!, names[i]!];
      return { ...d, names };
    });
  const addName = () => {
    const n = newName.trim();
    if (!n) return;
    if (draft.names.includes(n)) {
      toast.error("الاسم ده موجود قبل كده.");
      return;
    }
    setDraft((d) => ({ ...d, names: [...d.names, n], count: d.names.length + 1 }));
    setNewName("");
  };

  const save = useMutation({
    mutationFn: async () => {
      const value = floorConfig(draft);
      if (row.data?.id) {
        const { error } = await supabase
          .from("app_settings")
          .update({ value: value as never })
          .eq("id", row.data.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("app_settings").insert({
          company_id: me!.profile.company_id,
          scope: "company",
          key: FLOOR_SETTINGS_KEY,
          value: value as never,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["floor-settings"] });
      queryClient.invalidateQueries({ queryKey: ["pos-settings"] });
      toast.success("اتحفظ. الصالة هتظهر بالترتيب الجديد.");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const preview = baseLabels(floorConfig(draft));

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>ترابيزات الصالة</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <Button
              key={m.value}
              size="sm"
              variant={draft.mode === m.value ? "default" : "outline"}
              onClick={() => setMode(m.value)}
            >
              {m.label} <span className="ms-1 text-xs opacity-70">{m.hint}</span>
            </Button>
          ))}
        </div>

        {draft.mode !== "custom" ? (
          <label className="flex items-center gap-2 text-sm">
            عدد الترابيزات
            <Input
              type="number"
              min={1}
              max={200}
              className="h-9 w-24"
              value={draft.count}
              onChange={(e) => setDraft((d) => ({ ...d, count: Number(e.target.value) || 1 }))}
            />
          </label>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">رتّبهم بالأسهم زي ما هما في المكان.</p>
            <ol className="space-y-1">
              {draft.names.map((n, i) => (
                <li key={n} className="flex items-center gap-1 rounded border px-2 py-1 text-sm">
                  <span className="w-6 text-muted-foreground">{i + 1}</span>
                  <span className="flex-1">{n}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="لفوق"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="لتحت"
                    disabled={i === draft.names.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="امسح"
                    disabled={draft.names.length <= 1}
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        names: d.names.filter((x) => x !== n),
                        count: d.names.length - 1,
                      }))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ol>
            <div className="flex gap-2">
              <Input
                placeholder="اسم ترابيزة جديدة"
                value={newName}
                maxLength={20}
                className="h-9 max-w-xs"
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addName()}
              />
              <Button size="sm" variant="outline" icon={Plus} onClick={addName}>
                ضيف
              </Button>
            </div>
          </div>
        )}

        <label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
          <span>
            🚀 شكل فضائي ثلاثي الأبعاد (3D)
            <span className="block text-xs text-muted-foreground">
              نجوم وكواكب، والترابيزات منصات طايرة، والزباين رواد فضاء أنمي. اقفله يرجع الشكل
              العادي.
            </span>
          </span>
          <Switch
            checked={Boolean(draft.space)}
            onCheckedChange={(on) => setDraft((d) => ({ ...d, space: on }))}
          />
        </label>

        <p className="text-xs text-muted-foreground">
          هتظهر كده: {preview.slice(0, 8).join("، ")}
          {preview.length > 8 ? ` … (${preview.length} ترابيزة)` : ""}. الترابيزة الزيادة وقت الزحمة
          بتاخد اللي بعدها تلقائي.
        </p>
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          حفظ
        </Button>
      </CardContent>
    </Card>
  );
}
