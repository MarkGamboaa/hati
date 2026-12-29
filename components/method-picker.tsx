"use client";

import { useRef, type KeyboardEvent } from "react";
import { Banknote, Landmark } from "lucide-react";
import { SETTLEMENT_METHODS, type SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

const BANK_META: Partial<Record<SettlementMethod, { src: string; bg: string }>> = {
  GCash: { src: "/icons/banks/gcash.png", bg: "bg-[#007DFE]" },
  Maya: { src: "/icons/banks/maya.png", bg: "bg-black" },
  MariBank: { src: "/icons/banks/maribank.jpg", bg: "bg-white" },
  GoTyme: { src: "/icons/banks/gotyme.png", bg: "bg-[#00F0FF]" },
};

export function PaymentMethodBadge({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  const bank = BANK_META[method as SettlementMethod];
  if (bank) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border/60 shadow-2xs",
          bank.bg,
          className,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={bank.src}
          alt=""
          className="size-full object-contain"
          draggable={false}
        />
      </span>
    );
  }
  if (method === "Bank Transfer") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300",
          className,
        )}
      >
        <Landmark className="size-4" strokeWidth={1.9} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300",
        className,
      )}
    >
      <Banknote className="size-4" strokeWidth={1.9} />
    </span>
  );
}

function MethodIcon({ method }: { method: SettlementMethod }) {
  const bank = BANK_META[method];
  if (bank) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={bank.src}
        alt=""
        aria-hidden="true"
        className="size-full object-contain"
        draggable={false}
      />
    );
  }
  if (method === "Bank Transfer") {
    return <Landmark className="size-6" strokeWidth={1.9} aria-hidden="true" />;
  }
  return <Banknote className="size-6" strokeWidth={1.9} aria-hidden="true" />;
}

export function MethodPicker({
  value,
  onChange,
}: {
  value: SettlementMethod;
  onChange: (next: SettlementMethod) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (index: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (index + 1) % SETTLEMENT_METHODS.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (index - 1 + SETTLEMENT_METHODS.length) % SETTLEMENT_METHODS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = SETTLEMENT_METHODS.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      onChange(SETTLEMENT_METHODS[nextIndex]);
      refs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Payment method">
      {SETTLEMENT_METHODS.map((m, idx) => {
        const active = value === m;
        const bank = BANK_META[m];
        return (
          <button
            key={m}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={m}
            title={m}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(m)}
            onKeyDown={handleKeyDown(idx)}
            className={cn(
              "flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border transition-all outline-none active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              bank ? bank.bg : "bg-card text-muted-foreground hover:text-foreground",
              active
                ? "border-foreground ring-2 ring-foreground ring-offset-2 ring-offset-background"
                : "border-border opacity-70 hover:border-foreground/30 hover:opacity-100",
            )}
          >
            <MethodIcon method={m} />
          </button>
        );
      })}
    </div>
  );
}
