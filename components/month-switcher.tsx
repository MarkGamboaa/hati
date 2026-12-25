"use client";

import { useEffect, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useNavTransition } from "@/components/nav-progress";
import { addMonths, currentCycle, formatCycle } from "@/lib/cycle";

export function MonthSwitcher({ cycle }: { cycle: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const { activeTarget, isMonthChange, navigate } = useNavTransition();

  const displayCycle = activeTarget?.pathname === pathname && activeTarget.cycle ? activeTarget.cycle : cycle;
  const prev = addMonths(displayCycle, -1);
  const next = addMonths(displayCycle, 1);
  const isCurrent = displayCycle === currentCycle();

  useEffect(() => {
    router.prefetch(`${pathname}?m=${prev}`);
    router.prefetch(`${pathname}?m=${next}`);
  }, [router, pathname, prev, next]);

  const go = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };

  const prevHref = `${pathname}?m=${prev}`;
  const nextHref = `${pathname}?m=${next}`;
  const currentHref = isCurrent ? pathname : `${pathname}?m=${currentCycle()}`;

  return (
    <div className="inline-flex items-center rounded-full border border-border bg-card shadow-2xs">
      <Link
        href={prevHref}
        prefetch={true}
        onClick={go(prevHref)}
        aria-label={`Previous month (${formatCycle(prev)})`}
        className="inline-flex size-11 items-center justify-center rounded-l-full text-muted-foreground transition-colors hover:text-foreground active:bg-muted"
      >
        <ChevronLeft className="size-4" />
      </Link>
      <Link
        href={currentHref}
        prefetch={true}
        onClick={go(currentHref)}
        title={isCurrent ? "Current month" : "Jump to current month"}
        className="inline-flex min-w-22 items-center justify-center gap-1.5 px-2 text-sm font-medium tracking-tight tabular-nums text-foreground"
      >
        <span>{formatCycle(displayCycle)}</span>
        {isMonthChange && <Loader2 className="size-3 animate-spin text-primary" />}
      </Link>
      <Link
        href={nextHref}
        prefetch={true}
        onClick={go(nextHref)}
        aria-label={`Next month (${formatCycle(next)})`}
        className="inline-flex size-11 items-center justify-center rounded-r-full text-muted-foreground transition-colors hover:text-foreground active:bg-muted"
      >
        <ChevronRight className="size-4" />
      </Link>
    </div>
  );
}
