import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Music, Trash2, Upload } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { PRODUCT_IMAGE_BUCKET, useProductImageUrls } from "@/lib/product-images";

const KEY = "qr_menu_media";
const MAX_MUSIC = 12 * 1024 * 1024;
const MAX_PHOTO = 5 * 1024 * 1024;

type Media = { music: string | null; music_name?: string | null; backgrounds: string[] };

/**
 * The owner picks the public menu's music and background photos. Files go to the private photo
 * bucket; the menu page signs them on the server, so visitors never need a login.
 */
export function QrMenuMediaCard() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const musicInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const row = useQuery({
    queryKey: ["settings-qr-media"],
    queryFn: async () => {
      const { data, error } = await supabase.from("app_settings").select("id, value").eq("key", KEY).is("branch_id", null).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const media: Media = { music: null, backgrounds: [], ...((row.data?.value ?? {}) as Partial<Media>) };
  const previews = useProductImageUrls(media.backgrounds);

  const save = async (next: Media) => {
    if (row.data?.id) {
      const { error } = await supabase.from("app_settings").update({ value: next as never }).eq("id", row.data.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from("app_settings")
        .insert({ company_id: me!.profile.company_id, scope: "company", key: KEY, value: next as never });
      if (error) throw error;
    }
    await supabase.rpc("log_audit", {
      _action: "settings.qr_menu_media",
      _module: "settings",
      _entity_type: "app_settings",
      _new_values: next as never,
    });
  };

  const upload = async (file: File, kind: "music" | "photo") => {
    const ext = file.name.split(".").pop()?.toLowerCase() || (kind === "music" ? "mp3" : "jpg");
    const path = `${me!.profile.company_id}/menu-media/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(path, file, { contentType: file.type || (kind === "music" ? "audio/mpeg" : "image/jpeg") });
    if (error) throw error;
    return path;
  };

  const change = useMutation({
    mutationFn: async (action: { music?: File; photo?: File; removeMusic?: boolean; removePhoto?: string }) => {
      const next: Media = { ...media, backgrounds: [...media.backgrounds] };
      if (action.music) {
        if (action.music.size > MAX_MUSIC) throw new Error("حجم ملف الموسيقى أكبر من 12 ميجا");
        next.music = await upload(action.music, "music");
        next.music_name = action.music.name;
      }
      if (action.photo) {
        if (action.photo.size > MAX_PHOTO) throw new Error("حجم الصورة أكبر من 5 ميجا");
        next.backgrounds.push(await upload(action.photo, "photo"));
      }
      if (action.removeMusic) {
        next.music = null;
        next.music_name = null;
      }
      if (action.removePhoto) next.backgrounds = next.backgrounds.filter((p) => p !== action.removePhoto);
      await save(next);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings-qr-media"] });
      toast.success("اتحفظ. هيظهر في منيو الـ QR مع أول فتح للصفحة.");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>موسيقى وخلفيات منيو الـ QR</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            الموسيقى بتشتغل للزبون أول ما يلمس الصفحة، ويقدر يوقفها. لو مفيش ملف، بتشتغل موسيقى هادية تلقائية.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Music className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm">{media.music ? (media.music_name ?? "ملف موسيقى") : "الموسيقى التلقائية"}</span>
            <input
              ref={musicInput}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) change.mutate({ music: f });
                e.target.value = "";
              }}
            />
            <Button size="sm" variant="outline" icon={Upload} disabled={change.isPending} onClick={() => musicInput.current?.click()}>
              ارفع موسيقى (mp3)
            </Button>
            {media.music && (
              <Button size="sm" variant="ghost" icon={Trash2} disabled={change.isPending} onClick={() => change.mutate({ removeMusic: true })}>
                رجّع التلقائية
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            صور الخلفية بتتعرض أول الصفحة وبتتبدل كل 7 ثواني، وبعدها صور المكان الأساسية.
          </p>
          <div className="flex flex-wrap gap-2">
            {media.backgrounds.map((p) => (
              <div key={p} className="relative h-20 w-32 overflow-hidden rounded border bg-muted">
                {previews.data?.get(p) && <img src={previews.data.get(p)} alt="" className="size-full object-cover" />}
                <button
                  type="button"
                  aria-label="امسح الصورة"
                  className="absolute end-1 top-1 rounded bg-background/80 p-1"
                  onClick={() => change.mutate({ removePhoto: p })}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) change.mutate({ photo: f });
              e.target.value = "";
            }}
          />
          <Button size="sm" variant="outline" icon={Upload} disabled={change.isPending} onClick={() => photoInput.current?.click()}>
            ضيف صورة خلفية
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
