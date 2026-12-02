import { useCallback, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type Ask = {
  title: string;
  /** Extra text or a warning shown above the box. */
  description?: ReactNode;
  /** Shortest reason accepted (0 = optional). */
  minLength?: number;
  confirmLabel?: string;
  destructive?: boolean;
};

/**
 * Asks for a reason in a dialog that looks like the rest of the app (instead of the
 * browser's own prompt box). `ask()` resolves to the typed reason, or null if cancelled.
 * Render `dialog` once in the component.
 */
export function useReasonPrompt() {
  const [state, setState] = useState<Ask | null>(null);
  const [text, setText] = useState("");
  const resolver = useRef<((v: string | null) => void) | null>(null);

  const finish = (v: string | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setState(null);
  };

  const ask = useCallback(
    (a: Ask) =>
      new Promise<string | null>((resolve) => {
        resolver.current = resolve;
        setText("");
        setState(a);
      }),
    [],
  );

  const min = state?.minLength ?? 0;
  const ok = text.trim().length >= min;

  const dialog = (
    <Dialog open={state !== null} onOpenChange={(o) => !o && finish(null)}>
      <DialogContent dir="rtl" className="max-w-md">
        <DialogHeader>
          <DialogTitle>{state?.title}</DialogTitle>
          {state?.description && (
            <DialogDescription asChild>
              <div className="text-sm">{state.description}</div>
            </DialogDescription>
          )}
        </DialogHeader>
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={min > 0 ? "اكتب السبب" : "السبب (اختياري)"}
          rows={3}
        />
        {min > 0 && !ok && (
          <p className="text-xs text-muted-foreground">اكتب السبب ({min} حروف على الأقل)</p>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => finish(null)}>
            رجوع
          </Button>
          <Button
            variant={state?.destructive ? "destructive" : "default"}
            disabled={!ok}
            onClick={() => finish(text.trim())}
          >
            {state?.confirmLabel ?? "تأكيد"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { ask, dialog };
}
