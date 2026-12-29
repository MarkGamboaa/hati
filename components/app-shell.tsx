"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Layers, Plus, ReceiptText, SlidersHorizontal, Wallet } from "lucide-react";
import { AddSheet, type AddSheetTab } from "@/components/add-sheet";
import { HatiLogo } from "@/components/hati-logo";
import { MemberAvatar } from "@/components/member-avatar";
import { NavLink, useNavTransition } from "@/components/nav-progress";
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
  const { activeTarget, isRouteChange, isMonthChange } = useNavTransition();
  const [addOpen, setAddOpen] = useState(false);
  const [defaultTab, setDefaultTab] = useState<AddSheetTab>("expense");
  const activePathname = activeTarget?.pathname ?? pathname;
  const activeCycle = activeTarget?.cycle ?? cycle ?? currentCycle();
  const suffix = cycle || activeTarget?.cycle ? `?m=${activeCycle}` : "";

  const openAdd = () => {
    setDefaultTab(activePathname.startsWith("/installments") ? "installment" : "expense");
    setAddOpen(true);
  };

  const links = [
    {
      href: `/${suffix}`,
      label: "Home",
      Icon: Wallet,
      active: activePathname === "/",
      badgeActive: "bg-[#ff5f3d]/15 text-[#d93f21] dark:bg-[#ff6b4a]/20 dark:text-[#ff8a6b]",
      pillActive: "bg-[#ff5f3d]/12 text-[#c23318] dark:bg-[#ff6b4a]/18 dark:text-[#ff9a7b]",
    },
    {
      href: `/bills${suffix}`,
      label: "Expenses",
      Icon: ReceiptText,
      active: activePathname.startsWith("/bills"),
      badgeActive: "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300",
      pillActive: "bg-amber-500/12 text-amber-800 dark:bg-amber-400/16 dark:text-amber-300",
    },
    {
      href: `/installments${suffix}`,
      label: "Plans",
      Icon: Layers,
      active: activePathname.startsWith("/installments"),
      badgeActive: "bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300",
      pillActive: "bg-violet-500/12 text-violet-800 dark:bg-violet-400/16 dark:text-violet-300",
    },
    {
      href: "/settings",
      label: "Settings",
      Icon: SlidersHorizontal,
      active: activePathname.startsWith("/settings"),
      badgeActive: "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300",
      pillActive: "bg-emerald-500/12 text-emerald-800 dark:bg-emerald-400/16 dark:text-emerald-300",
    },
  ];

  const mobileNavItem = ({ href, label, Icon, active, badgeActive }: (typeof links)[number]) => (
    <NavLink
      key={label}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "flex h-7 w-11 items-center justify-center rounded-full transition-colors",
          active ? badgeActive : "bg-transparent",
        )}
      >
        <Icon className="size-[19px]" strokeWidth={active ? 2.3 : 1.8} aria-hidden="true" />
      </span>
      <span>{label}</span>
    </NavLink>
  );

  return (
    <div className="min-h-dvh bg-background md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        Skip to content
      </a>
      <PullToRefresh />

      {/* Desktop Floating Island Sidebar */}
      <aside
        aria-label="Sidebar"
        className="hidden md:fixed md:inset-y-4 md:left-4 md:z-30 md:flex md:w-60 md:flex-col md:rounded-3xl md:border md:border-border/80 md:bg-card/90 md:shadow-xl md:shadow-black/5 md:backdrop-blur-xl dark:md:shadow-black/30"
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <HatiLogo className="size-10 rounded-2xl shadow-md shadow-[#e04322]/25" />
            <div className="leading-none">
              <span className="font-display text-xl font-extrabold tracking-tight text-foreground">Hati</span>
              <span className="mt-0.5 block text-[11px] font-medium text-muted-foreground">Shared Wallet</span>
            </div>
          </div>
          <ThemeQuickToggle />
        </div>

        <div className="px-4 pb-4">
          <Button
            type="button"
            onClick={openAdd}
            size="sm"
            className="h-11 w-full justify-center rounded-2xl bg-gradient-to-r from-[#ff5f3d] via-[#ef4444] to-[#e11d48] text-sm font-semibold text-white shadow-lg shadow-[#e04322]/25 transition-all hover:brightness-105 active:scale-[0.98]"
          >
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            <span>Split something</span>
          </Button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-1.5 px-3">
          {links.map(({ href, label, Icon, active, badgeActive, pillActive }) => (
            <NavLink
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded-2xl px-2.5 text-sm font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? pillActive
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-xl transition-colors",
                  active ? badgeActive : "bg-muted/80 text-muted-foreground",
                )}
              >
                <Icon className="size-4" strokeWidth={active ? 2.25 : 1.85} aria-hidden="true" />
              </span>
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <NavLink
          href="/profile"
          aria-current={activePathname.startsWith("/profile") ? "page" : undefined}
          className={cn(
            "m-3 flex items-center gap-2.5 rounded-2xl border border-border/70 bg-muted/45 px-3 py-2.5 transition-colors outline-none hover:bg-muted/85 focus-visible:ring-2 focus-visible:ring-ring",
            activePathname.startsWith("/profile") && "border-primary/40 bg-accent",
          )}
        >
          <MemberAvatar name={viewer.display_name} src={viewer.avatar_url} className="size-8 text-[11px]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight text-foreground">{viewer.display_name}</p>
            <p className="truncate text-[11px] text-muted-foreground">{viewer.email}</p>
          </div>
        </NavLink>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 flex-1 md:pl-68">
        <main
          id="main-content"
          tabIndex={-1}
          aria-busy={isMonthChange}
          className={cn(
            "mx-auto w-full max-w-lg px-4 pt-5 pb-nav transition-opacity duration-150 outline-none md:max-w-5xl md:px-10 md:pt-8 md:pb-14",
            isMonthChange && "pointer-events-none opacity-60",
          )}
        >
          {isRouteChange ? <ContentSkeleton /> : children}
        </main>
      </div>

      {/* Mobile Floating Pill Dock */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
      >
        <div className="pointer-events-auto mx-auto flex max-w-md items-center justify-between rounded-3xl border border-border/80 bg-card/92 px-2 py-1.5 shadow-xl shadow-black/10 backdrop-blur-xl dark:shadow-black/40">
          {mobileNavItem(links[0])}
          {mobileNavItem(links[1])}

          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={openAdd}
              aria-label="Split something"
              className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff5f3d] via-[#ef4444] to-[#e11d48] text-white shadow-lg shadow-[#e04322]/35 transition-transform outline-none active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <Plus className="size-6" strokeWidth={2.5} aria-hidden="true" />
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
