"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, Home, Plus, Receipt, Settings } from "lucide-react";
import { AddSheet, type AddSheetTab } from "@/components/add-sheet";
import { HatiLogo } from "@/components/hati-logo";
import { MemberAvatar } from "@/components/member-avatar";
import { useNavTransition } from "@/components/nav-progress";
import { ContentSkeleton } from "@/components/page-skeleton";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { ThemeQuickToggle } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { currentCycle } from "@/lib/cycle";
import type { BillingAccount, Member } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  cycle?: string;
  viewer: Member;
  members: Member[];
  accounts: BillingAccount[];
  children: ReactNode;
};

export function AppShell({ cycle, viewer, members, accounts, children }: Props) {
  const pathname = usePathname();
  const { activeTarget, isRouteChange, isMonthChange, navigate } = useNavTransition();
  const [addOpen, setAddOpen] = useState(false);
  const [defaultTab, setDefaultTab] = useState<AddSheetTab>("expense");
  const activePathname = activeTarget?.pathname ?? pathname;
  const activeCycle = activeTarget?.cycle ?? cycle ?? currentCycle();
  const suffix = cycle || activeTarget?.cycle ? `?m=${activeCycle}` : "";

  const go = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };

  const openAdd = () => {
    setDefaultTab(activePathname.startsWith("/installments") ? "installment" : "expense");
    setAddOpen(true);
  };

  const links = [
    { href: `/${suffix}`, label: "Home", Icon: Home, active: activePathname === "/" },
    { href: `/bills${suffix}`, label: "Bills", Icon: Receipt, active: activePathname.startsWith("/bills") },
    { href: `/installments${suffix}`, label: "Installments", Icon: CalendarClock, active: activePathname.startsWith("/installments") },
    { href: "/settings", label: "Settings", Icon: Settings, active: activePathname.startsWith("/settings") },
  ];

  const mobileNavItem = ({ href, label, Icon, active }: (typeof links)[number]) => (
    <Link
      key={label}
      href={href}
      prefetch={true}
      onClick={go(href)}
      className={cn(
        "flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
        active ? "text-primary" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-5" strokeWidth={active ? 2.2 : 1.75} />
      <span>{label}</span>
    </Link>
  );

  return (
    <div className="min-h-dvh bg-background md:flex">
      <PullToRefresh />
      {/* Desktop Sidebar (Mercury-inspired calm monochrome rail) */}
      <aside
        aria-label="Sidebar navigation"
        className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-56 md:flex-col md:border-r md:border-border md:bg-card"
      >
        <div className="flex items-center justify-between px-5 pt-6 pb-5">
          <div className="flex items-center gap-2.5">
            <HatiLogo className="size-8" />
            <span className="text-base font-semibold tracking-tight text-foreground">Hati</span>
          </div>
          <ThemeQuickToggle />
        </div>

        <div className="px-3.5 pb-4">
          <Button type="button" onClick={openAdd} size="sm" className="h-10 w-full justify-center rounded-lg">
            <Plus className="size-4" strokeWidth={2.25} />
            <span>New</span>
          </Button>
        </div>

        <nav className="flex-1 space-y-0.5 px-3">
          {links.map(({ href, label, Icon, active }) => (
            <Link
              key={label}
              href={href}
              prefetch={true}
              onClick={go(href)}
              className={cn(
                "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/12 text-primary"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <Icon className="size-4" strokeWidth={active ? 2.1 : 1.75} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>

        <Link
          href="/profile"
          prefetch={true}
          onClick={go("/profile")}
          className={cn(
            "flex items-center gap-2.5 border-t border-border px-4 py-3.5 transition-colors hover:bg-muted/50",
            activePathname.startsWith("/profile") && "bg-primary/10",
          )}
        >
          <MemberAvatar name={viewer.display_name} src={viewer.avatar_url} className="size-8 text-[11px]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium leading-tight text-foreground">{viewer.display_name}</p>
            <p className="truncate text-[11px] text-muted-foreground">{viewer.email}</p>
          </div>
        </Link>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 flex-1 md:pl-56">
        <main
          className={cn(
            "mx-auto w-full max-w-lg px-4 pt-5 pb-nav transition-opacity duration-150 md:max-w-5xl md:px-10 md:pt-9 md:pb-14",
            isMonthChange && "pointer-events-none opacity-60",
          )}
        >
          {isRouteChange ? <ContentSkeleton /> : children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/92 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="mx-auto flex max-w-lg items-center justify-between px-2 pt-1.5">
          {mobileNavItem(links[0])}
          {mobileNavItem(links[1])}

          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={openAdd}
              aria-label="New entry"
              className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/25 transition-transform active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.25} />
            </button>
          </div>

          {mobileNavItem(links[2])}
          {mobileNavItem(links[3])}
        </div>
      </nav>

      <AddSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        defaultTab={defaultTab}
        cycle={activeCycle}
        viewer={viewer}
        members={members}
        accounts={accounts}
      />
    </div>
  );
}
