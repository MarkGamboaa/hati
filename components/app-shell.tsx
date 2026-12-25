"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, Home, Plus, Receipt, Settings } from "lucide-react";
import { AddSheet, type AddSheetTab } from "@/components/add-sheet";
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
  const [addOpen, setAddOpen] = useState(false);
  const [defaultTab, setDefaultTab] = useState<AddSheetTab>("expense");
  const activeCycle = cycle ?? currentCycle();
  const suffix = cycle ? `?m=${cycle}` : "";

  const openAdd = () => {
    setDefaultTab(pathname.startsWith("/installments") ? "installment" : "expense");
    setAddOpen(true);
  };

  const navItem = (href: string, label: string, Icon: typeof Home, active: boolean) => (
    <Link
      href={href}
      className={cn(
        "flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-5" strokeWidth={active ? 2.2 : 1.75} />
      <span>{label}</span>
    </Link>
  );

  return (
    <div className="min-h-dvh bg-background">
      <main className="mx-auto w-full max-w-lg px-4 pt-4 pb-nav">{children}</main>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/92 backdrop-blur-md pb-safe"
      >
        <div className="mx-auto flex max-w-lg items-center justify-between px-2 pt-1.5">
          {navItem(`/${suffix}`, "Home", Home, pathname === "/")}
          {navItem(`/bills${suffix}`, "Bills", Receipt, pathname.startsWith("/bills"))}

          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={openAdd}
              aria-label="Add expense, installment, or settlement"
              className="flex size-12 items-center justify-center rounded-full bg-foreground text-background shadow-md transition-transform active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.25} />
            </button>
          </div>

          {navItem(`/installments${suffix}`, "Installments", CalendarClock, pathname.startsWith("/installments"))}
          {navItem("/settings", "Settings", Settings, pathname.startsWith("/settings"))}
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
