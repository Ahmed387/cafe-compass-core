import { useEffect, useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Confirmation for actions that wipe real data. The person types a word (and a reason when asked)
 * before the button unlocks; both reset every time the dialog opens, so nothing stays armed.
 */
export function TypedConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  word,
  askReason = false,
  confirmLabel,
  pending = false,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  /** The exact word to type, e.g. "حذف". */
  word: string;
  askReason?: boolean;
  confirmLabel: string;
  pending?: boolean;
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) {
      setTyped("");
      setReason("");
    }
  }, [open]);
  const ready = typed.trim() === word && (!askReason || reason.trim().length >= 3) && !pending;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {askReason && (
          <div className="space-y-1">
            <Label htmlFor="typed-confirm-reason">سبب الحذف (هيتسجل في سجل التغييرات)</Label>
            <Input id="typed-confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="typed-confirm-word">اكتب «{word}» للتأكيد</Label>
          <Input
            id="typed-confirm-word"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={word}
            autoComplete="off"
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>إلغاء</AlertDialogCancel>
          <Button variant="destructive" disabled={!ready} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
