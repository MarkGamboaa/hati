"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { formatPesoInput } from "@/lib/money";
import { cn } from "@/lib/utils";

type PesoInputProps = React.ComponentProps<typeof Input> & {
  containerClassName?: string;
};

function caretForTokens(formatted: string, tokensBefore: number): number {
  if (tokensBefore <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] !== ",") seen++;
    if (seen === tokensBefore) return i + 1;
  }
  return formatted.length;
}

function PesoInput({ className, containerClassName, onChange, value, defaultValue, ...props }: PesoInputProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const raw = el.value;
    const caret = el.selectionStart ?? raw.length;
    const cleanedRaw = raw.replace(/[^0-9.]/g, "");
    let tokensBefore = raw.slice(0, caret).replace(/[^0-9.]/g, "").length;
    const formatted = formatPesoInput(raw);

    // If formatPesoInput synthesized a leading "0" for a bare leading dot (".5" -> "0.5"),
    // shift the caret past the synthesized zero so typing ".50" yields "0.50" instead of "50.".
    if (cleanedRaw.startsWith(".") && tokensBefore > 0) {
      tokensBefore += 1;
    }

    if (el.value !== formatted) {
      el.value = formatted;
      const nextCaret = caretForTokens(formatted, tokensBefore);
      requestAnimationFrame(() => {
        if (document.activeElement === el) {
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    }
    onChange?.(e);
  };

  const formattedValue = typeof value === "string" ? formatPesoInput(value) : value;
  const formattedDefault = typeof defaultValue === "string" ? formatPesoInput(defaultValue) : defaultValue;

  return (
    <div className={cn("relative", containerClassName)}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
      >
        ₱
      </span>
      <Input
        type="text"
        inputMode="decimal"
        className={cn("h-11 pl-7 tabular-nums", className)}
        value={formattedValue}
        defaultValue={formattedDefault}
        onChange={handleChange}
        {...props}
      />
    </div>
  );
}

export { PesoInput };
