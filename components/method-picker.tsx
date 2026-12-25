"use client";

import { Banknote, Landmark } from "lucide-react";
import { SETTLEMENT_METHODS, type SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

const BANK_META: Partial<Record<SettlementMethod, { src: string; bg: string }>> = {
  GCash: { src: "/icons/banks/gcash.png", bg: "bg-[#007DFE]" },
  Maya: { src: "/icons/banks/maya.png", bg: "bg-black" },
  MariBank: { src: "/icons/banks/maribank.jpg", bg: "bg-white" },
};

function MethodIcon({ method }: { method: SettlementMethod }) {
  const bank = BANK_META[method];
  if (bank) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={bank.src}
        alt={method}
        className="size-full object-contain"
        draggable={false}
      />
    );
  }
  if (method === "Bank Transfer") {
    return <Landmark className="size-6" strokeWidth={1.9} />;
  }
  return <Banknote className="size-6" strokeWidth={1.9} />;
}

export function MethodPicker({
  value,
  onChange,
}: {
  value: SettlementMethod;
  onChange: (next: SettlementMethod) => void;
}) {
  return (
    <div className="grid grid-cols-5 gap-2.5" role="radiogroup" aria-label="Payment method">
      {SETTLEMENT_METHODS.map((m) => {
        const active = value === m;
        const bank = BANK_META[m];
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={m}
            title={m}
            onClick={() => onChange(m)}
            className={cn(
              "flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border transition-all active:scale-95",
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
