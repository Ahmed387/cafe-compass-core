import { Check, ChevronsUpDown, ListPlus, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { itemMatches, type SearchableItem } from "@/lib/item-search";

export { itemMatches, searchKey } from "@/lib/item-search";

export type PickableItem = SearchableItem & {
  /** Shown on the right of a row, e.g. stock on hand or cost. */
  hint?: string;
};

type Lang = "en" | "ar";

const label = (item: PickableItem, lang: Lang) =>
  (lang === "ar" ? item.name_ar || item.name : item.name || item.name_ar) ?? "—";

const otherName = (item: PickableItem, lang: Lang) => {
  const other = lang === "ar" ? item.name : item.name_ar;
  return other && other !== label(item, lang) ? other : null;
};

/** A drop-down you can type into to find an item by its Arabic or English name. */
export function ItemCombobox({
  items,
  value,
  onChange,
  lang,
  placeholder,
  className,
  disabledIds,
}: {
  items: PickableItem[];
  value: string;
  onChange: (id: string) => void;
  lang: Lang;
  placeholder?: string;
  className?: string;
  /** Items already used elsewhere in the form; they stay visible but are marked. */
  disabledIds?: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = items.find((i) => i.id === value);
  const shown = useMemo(
    () => items.filter((i) => itemMatches(i, query)).slice(0, 200),
    [items, query],
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={`w-full justify-between gap-2 px-3 font-normal ${className ?? ""}`}
        >
          <span className="truncate text-start">
            {selected
              ? label(selected, lang)
              : (placeholder ?? (lang === "ar" ? "اختار صنف" : "Select item"))}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(24rem,90vw)] min-w-[var(--radix-popover-trigger-width)] p-0"
        align="start"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <Command shouldFilter={false}>
          <CommandInput
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            placeholder={lang === "ar" ? "اكتب اسم الصنف..." : "Type an item name..."}
          />
          <CommandList>
            <CommandEmpty>{lang === "ar" ? "مفيش صنف بالاسم ده" : "No matching item"}</CommandEmpty>
            <CommandGroup>
              {shown.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.id}
                  onSelect={() => {
                    onChange(item.id);
                    setOpen(false);
                    setQuery("");
                  }}
                  className="items-start py-2"
                >
                  <Check
                    className={`mt-0.5 size-4 ${value === item.id ? "opacity-100" : "opacity-0"}`}
                  />
                  <span className="min-w-0 flex-1 text-start">
                    <span className="block truncate font-medium">{label(item, lang)}</span>
                    {otherName(item, lang) && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {otherName(item, lang)}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {disabledIds?.has(item.id) && item.id !== value && (
                      <Badge variant="secondary" className="text-[10px]">
                        {lang === "ar" ? "موجود" : "added"}
                      </Badge>
                    )}
                    {item.hint && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {item.hint}
                      </span>
                    )}
                    {item.unit && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {item.unit}
                      </Badge>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** "Add several items": search, tick as many as you want, and they are added as rows at once. */
export function MultiItemPicker({
  items,
  lang,
  onAdd,
  existingIds,
  buttonLabel,
}: {
  items: PickableItem[];
  lang: Lang;
  onAdd: (ids: string[]) => void;
  /** Items already in the form are shown ticked-off and not added twice. */
  existingIds?: Set<string>;
  buttonLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const shown = useMemo(() => items.filter((i) => itemMatches(i, query)), [items, query]);

  const toggle = (id: string) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const close = () => {
    setOpen(false);
    setQuery("");
    setPicked([]);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <ListPlus className="size-4" />
        {buttonLabel ?? (lang === "ar" ? "إضافة أكتر من صنف" : "Add several items")}
      </Button>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="max-h-[90vh] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{lang === "ar" ? "اختار الأصناف" : "Pick items"}</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              className="ps-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter ticks the only match, so you can type, Enter, type, Enter.
                const only = shown.length === 1 ? shown[0] : undefined;
                if (e.key === "Enter" && only && !existingIds?.has(only.id)) {
                  e.preventDefault();
                  toggle(only.id);
                  setQuery("");
                }
              }}
              placeholder={lang === "ar" ? "اكتب اسم الصنف..." : "Type an item name..."}
            />
          </div>
          <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border">
            {shown.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">
                {lang === "ar" ? "مفيش صنف بالاسم ده" : "No matching item"}
              </p>
            ) : (
              shown.map((item) => {
                const already = existingIds?.has(item.id) ?? false;
                const checked = already || picked.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className={`flex cursor-pointer items-center gap-3 border-b border-border px-3 py-2 text-sm last:border-b-0 hover:bg-muted/50 ${already ? "opacity-60" : ""}`}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={already}
                      onCheckedChange={() => toggle(item.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{label(item, lang)}</span>
                      {otherName(item, lang) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {otherName(item, lang)}
                        </span>
                      )}
                    </span>
                    {already && (
                      <Badge variant="secondary" className="text-[10px]">
                        {lang === "ar" ? "موجود" : "added"}
                      </Badge>
                    )}
                    {item.hint && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {item.hint}
                      </span>
                    )}
                    {item.unit && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {item.unit}
                      </Badge>
                    )}
                  </label>
                );
              })
            )}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <span className="self-center text-sm text-muted-foreground">
              {lang === "ar" ? `مختار ${picked.length}` : `${picked.length} selected`}
            </span>
            <span className="flex gap-2">
              <Button type="button" variant="outline" onClick={close}>
                {lang === "ar" ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                type="button"
                disabled={!picked.length}
                onClick={() => {
                  onAdd(picked);
                  close();
                }}
              >
                {lang === "ar" ? `إضافة ${picked.length}` : `Add ${picked.length}`}
              </Button>
            </span>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
