"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, currentCycle, formatCycle } from "@/lib/cycle";

export function MonthSwitcher({ cycle }: { cycle: string }) {
  const pathname = usePathname();
  const prev = addMonths(cycle, -1);
  const next = addMonths(cycle, 1);
  const isCurrent = cycle === currentCycle();

  return (
    <div className="inline-flex items-center rounded-full border border-border bg-card shadow-2xs">
      <Link
        href={`${pathname}?m=${prev}`}
        aria-label={`Previous month (${formatCycle(prev)})`}
        className="inline-flex size-11 items-center justify-center rounded-l-full text-muted-foreground transition-colors hover:text-foreground active:bg-muted"
      >
        <ChevronLeft className="size-4" />
      </Link>
      <Link
        href={isCurrent ? pathname : `${pathname}?m=${currentCycle()}`}
        title={isCurrent ? "Current month" : "Jump to current month"}
        className="px-2.5 text-sm font-medium tracking-tight tabular-nums text-foreground"
      >
        {formatCycle(cycle)}
      </Link>
      <Link
        href={`${pathname}?m=${next}`}
        aria-label={`Next month (${formatCycle(next)})`}
        className="inline-flex size-11 items-center justify-center rounded-r-full text-muted-foreground transition-colors hover:text-foreground active:bg-muted"
      >
        <ChevronRight className="size-4" />
      </Link>
    </div>
  );
}
