import { Music, Pause, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AmbientMusic } from "@/lib/ambient-music";

const PREF_KEY = "menu-music";

function readPref() {
  try {
    return window.localStorage.getItem(PREF_KEY);
  } catch {
    return null;
  }
}

function writePref(value: "on" | "off") {
  try {
    window.localStorage.setItem(PREF_KEY, value);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

/**
 * Background music while the menu is open. It starts by itself where the browser allows
 * sound; otherwise on the visitor's first touch anywhere (unless they turned it off before).
 * It can be paused or muted from the floating control.
 */
/** The owner's uploaded track, looped; same controls as the generated music. */
class TrackMusic {
  private audio: HTMLAudioElement;
  constructor(src: string) {
    this.audio = new Audio(src);
    this.audio.loop = true;
    this.audio.volume = 0.55;
  }
  async start() {
    await this.audio.play();
  }
  stop() {
    this.audio.pause();
  }
  setMuted(muted: boolean) {
    this.audio.muted = muted;
  }
  dispose() {
    this.audio.pause();
    this.audio.src = "";
  }
}

export function MenuMusic({ ar, src = null }: { ar: boolean; src?: string | null }) {
  const music = useRef<AmbientMusic | TrackMusic | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  const play = async () => {
    music.current ??= src ? new TrackMusic(src) : new AmbientMusic();
    try {
      await music.current.start();
      music.current.setMuted(muted);
      setPlaying(true);
      writePref("on");
    } catch {
      setPlaying(false);
    }
  };

  const pause = () => {
    music.current?.stop();
    setPlaying(false);
    writePref("off");
  };

  // A new upload replaces the old track straight away.
  useEffect(() => {
    music.current?.dispose();
    music.current = null;
    setPlaying(false);
  }, [src]);

  useEffect(() => {
    if (readPref() === "off") return;
    let done = false;
    const events = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;
    const remove = () => events.forEach((name) => window.removeEventListener(name, kick, true));
    const kick = () => {
      if (done) return;
      done = true;
      remove();
      void play();
    };
    // Try right away: browsers that allow sound (the visitor played here before) start now.
    // The others block it until the first touch, so the first tap anywhere starts it, no button needed.
    // Only the uploaded track tries to start alone; the generated music needs a touch to build its sound.
    if (!src) {
      events.forEach((name) => window.addEventListener(name, kick, true));
      return remove;
    }
    music.current ??= new TrackMusic(src);
    music.current
      .start()
      .then(() => {
        done = true;
        music.current?.setMuted(muted);
        setPlaying(true);
      })
      .catch(() => events.forEach((name) => window.addEventListener(name, kick, true)));
    return remove;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => () => music.current?.dispose(), []);

  // Stop when the tab is hidden, resume when the visitor comes back.
  useEffect(() => {
    const onVisibility = () => {
      if (!music.current || !playing) return;
      if (document.hidden) music.current.stop();
      else void music.current.start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [playing]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    music.current?.setMuted(next);
  };

  const pill =
    "inline-flex items-center gap-2 rounded-full border border-soft-gold/50 bg-soft-night/80 px-3 py-2 text-xs font-bold text-soft-gold shadow-soft-card backdrop-blur transition hover:bg-soft-surface";

  return (
    <div
      className="fixed bottom-4 start-4 z-40 flex gap-2"
      onPointerDown={(event) => event.stopPropagation()}
    >
      {playing ? (
        <>
          <button
            type="button"
            className={pill}
            onClick={pause}
            aria-label={ar ? "إيقاف الموسيقى" : "Pause music"}
          >
            <Pause className="size-4" aria-hidden />
            {ar ? "إيقاف" : "Pause"}
          </button>
          <button
            type="button"
            className={pill}
            onClick={toggleMute}
            aria-label={muted ? (ar ? "تشغيل الصوت" : "Unmute") : ar ? "كتم الصوت" : "Mute"}
          >
            {muted ? (
              <VolumeX className="size-4" aria-hidden />
            ) : (
              <Volume2 className="size-4" aria-hidden />
            )}
          </button>
        </>
      ) : (
        <button type="button" className={pill} onClick={() => void play()}>
          <Music className="size-4" aria-hidden />
          {ar ? "شغّل الموسيقى" : "Play music"}
        </button>
      )}
    </div>
  );
}
