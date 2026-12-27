"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { NavLink, useNavTransition } from "@/components/nav-progress";
import { addMonths, compareCycles, currentCycle, formatCycle } from "@/lib/cycle";
import { cn } from "@/lib/utils";

export function MonthSwitcher({ cycle }: { cycle: string }) {
  const pathname = usePathname();
  const { activeTarget, isMonthChange } = useNavTransition();
  const [direction, setDirection] = useState<"prev" | "next" | null>(null);

  const displayCycle = activeTarget?.pathname === pathname && activeTarget.cycle ? activeTarget.cycle : cycle;
  const prev = addMonths(displayCycle, -1);
  const next = addMonths(displayCycle, 1);
  const current = currentCycle();
  const isCurrent = displayCycle === current;

  const prevHref = `${pathname}?m=${prev}`;
  const nextHref = `${pathname}?m=${next}`;
  const currentHref = `${pathname}?m=${current}`;

  const labelContent = (
    <span className="relative flex flex-col items-center justify-center">
      <span
        key={displayCycle}
        className={cn(
          "transition-opacity duration-150",
          direction === "next" && "animate-[month-slide-next_180ms_cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none",
          direction === "prev" && "animate-[month-slide-prev_180ms_cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none",
          isMonthChange && "text-primary",
        )}
      >
        {formatCycle(displayCycle)}
      </span>
      {isMonthChange && (
        <span
          aria-hidden="true"
          className="absolute -bottom-2 flex items-center gap-1"
        >
          <span className="size-1 rounded-full bg-primary animate-[dot-wave_0.9s_ease-in-out_infinite] motion-reduce:animate-none" />
          <span className="size-1 rounded-full bg-primary animate-[dot-wave_0.9s_ease-in-out_0.15s_infinite] motion-reduce:animate-none" />
          <span className="size-1 rounded-full bg-primary animate-[dot-wave_0.9s_ease-in-out_0.3s_infinite] motion-reduce:animate-none" />
        </span>
      )}
    </span>
  );

  return (
    <div
      className={cn(
        "relative inline-flex items-center overflow-hidden rounded-full border bg-card shadow-2xs transition-[border-color,box-shadow] duration-200",
        isMonthChange
          ? "border-primary/45 shadow-[0_0_0_1px_color-mix(in_srgb,var(--primary)_18%,transparent)]"
          : "border-border",
      )}
      role="group"
      aria-label="Billing month"
    >
      {/* Subtle light shimmer sweep while switching months */}
      {isMonthChange && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
        >
          <span className="block h-full w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-primary/14 to-transparent animate-[month-shimmer_1.1s_ease-in-out_infinite] motion-reduce:animate-none" />
        </span>
      )}

      <NavLink
        href={prevHref}
        onClick={() => setDirection("prev")}
        aria-label={`Previous month (${formatCycle(prev)})`}
        className="relative z-10 inline-flex size-11 items-center justify-center rounded-l-full text-muted-foreground transition-colors outline-none hover:text-foreground active:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </NavLink>

      {isCurrent ? (
        <span
          aria-current="date"
          className="relative z-10 inline-flex min-h-11 min-w-24 items-center justify-center px-2 text-sm font-medium tracking-tight tabular-nums text-foreground"
        >
          {labelContent}
        </span>
      ) : (
        <NavLink
          href={currentHref}
          onClick={() => setDirection(compareCycles(current, displayCycle) >= 0 ? "next" : "prev")}
          aria-label={`Jump to current month (${formatCycle(current)})`}
          title="Jump to current month"
          className="relative z-10 inline-flex min-h-11 min-w-24 items-center justify-center px-2 text-sm font-medium tracking-tight tabular-nums text-foreground transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {labelContent}
        </NavLink>
      )}

      <NavLink
        href={nextHref}
        onClick={() => setDirection("next")}
        aria-label={`Next month (${formatCycle(next)})`}
        className="relative z-10 inline-flex size-11 items-center justify-center rounded-r-full text-muted-foreground transition-colors outline-none hover:text-foreground active:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </NavLink>
    </div>
  );
}
