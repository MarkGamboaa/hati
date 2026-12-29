"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { ArrowLeft, Download, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { deleteSettlement } from "@/app/actions";
import { PaymentMethodBadge } from "@/components/method-picker";
import { NavLink } from "@/components/nav-progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCycle, formatShortDate, todayISO } from "@/lib/cycle";
import { centavosToInput, formatPeso, sumCentavos } from "@/lib/money";
import { SETTLEMENT_METHODS, type Member, type Settlement, type SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  viewer: Member;
  members: Member[];
  settlements: Settlement[];
};

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function manilaDateISO(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : todayISO(d);
}

export function HistoryView({ viewer, members, settlements }: Props) {
  const [query, setQuery] = useState("");
  const [personId, setPersonId] = useState<string>("all");
  const [method, setMethod] = useState<SettlementMethod | "all">("all");
  const [confirmDelete, setConfirmDelete] = useState<Settlement | null>(null);
  const [, startTransition] = useTransition();

  const [optSettlements, applySettlement] = useOptimistic(
    settlements,
    (state: Settlement[], id: string) => state.filter((s) => s.id !== id),
  );

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const otherMembers = useMemo(() => members.filter((m) => m.id !== viewer.id), [members, viewer.id]);

  const usedMethods = useMemo(() => {
    const set = new Set(optSettlements.map((s) => s.method));
    return SETTLEMENT_METHODS.filter((m) => set.has(m));
  }, [optSettlements]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return optSettlements.filter((s) => {
      if (personId !== "all" && s.from_member_id !== personId && s.to_member_id !== personId) return false;
      if (method !== "all" && s.method !== method) return false;
      if (!q) return true;
      const from = memberMap.get(s.from_member_id)?.display_name?.toLowerCase() ?? "";
      const to = memberMap.get(s.to_member_id)?.display_name?.toLowerCase() ?? "";
      return (
        from.includes(q) ||
        to.includes(q) ||
        s.method.toLowerCase().includes(q) ||
        (s.note?.toLowerCase().includes(q) ?? false) ||
        formatCycle(s.cycle_month).toLowerCase().includes(q)
      );
    });
  }, [optSettlements, personId, method, query, memberMap]);

  const totalSent = useMemo(
    () => sumCentavos(filtered.filter((s) => s.from_member_id === viewer.id).map((s) => s.amount_centavos)),
    [filtered, viewer.id],
  );

  const totalReceived = useMemo(
    () => sumCentavos(filtered.filter((s) => s.to_member_id === viewer.id).map((s) => s.amount_centavos)),
    [filtered, viewer.id],
  );

  const groupedByMonth = useMemo(() => {
    const map = new Map<string, Settlement[]>();
    for (const s of filtered) {
      const list = map.get(s.cycle_month) ?? [];
      list.push(s);
      map.set(s.cycle_month, list);
    }
    return [...map.entries()].map(([cycle, items]) => ({
      cycle,
      items,
      total: sumCentavos(items.map((i) => i.amount_centavos)),
    }));
  }, [filtered]);

  const handleDelete = (id: string) => {
    startTransition(async () => {
      applySettlement(id);
      const res = await deleteSettlement(id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Payment removed");
    });
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      toast.info("No payments to export.");
      return;
    }
    const header = ["Date", "Month", "From", "To", "Method", "Amount (PHP)", "Note"];
    const rows = filtered.map((s) => [
      s.settled_at ? manilaDateISO(s.settled_at) : "",
      formatCycle(s.cycle_month),
      memberMap.get(s.from_member_id)?.display_name ?? "Member",
      memberMap.get(s.to_member_id)?.display_name ?? "Member",
      s.method,
      centavosToInput(s.amount_centavos).replace(/,/g, ""),
      s.note ?? "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hati-payments-${todayISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} ${filtered.length === 1 ? "payment" : "payments"}`);
  };

  const hasFilters = personId !== "all" || method !== "all" || query.trim() !== "";

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon-sm" className="-ml-2">
            <NavLink href="/" aria-label="Back to Home">
              <ArrowLeft className="size-4" />
            </NavLink>
          </Button>
          <h1 className="truncate font-display text-2xl font-extrabold tracking-tight text-foreground">
            Payment history
          </h1>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="h-9 shrink-0 rounded-full px-3.5 text-xs"
        >
          <Download className="size-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </Button>
      </header>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">You sent</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {formatPeso(totalSent)}
          </p>
        </div>
        <div className="rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">You received</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-positive">
            {formatPeso(totalReceived)}
          </p>
        </div>
      </div>

      {/* Search + Person & Bank filters */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by person, bank, month, or note…"
            aria-label="Search payment history"
            className="h-10 rounded-xl bg-card pl-8 pr-8 text-xs"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-0.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter payments"
          className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
        >
          <button
            type="button"
            aria-pressed={personId === "all"}
            onClick={() => setPersonId("all")}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              personId === "all"
                ? "bg-foreground text-background shadow-xs"
                : "border border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            All people
          </button>
          {otherMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={personId === m.id}
              onClick={() => setPersonId(personId === m.id ? "all" : m.id)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                personId === m.id
                  ? "bg-foreground text-background shadow-xs"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {m.display_name}
            </button>
          ))}

          {usedMethods.length > 0 && (
            <>
              <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
              {usedMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={method === m}
                  onClick={() => setMethod(method === m ? "all" : m)}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    method === m
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Month-grouped timeline */}
      {groupedByMonth.length === 0 ? (
        <div className="space-y-2 rounded-3xl border border-dashed border-border px-5 py-12 text-center">
          <p className="text-sm font-medium text-foreground">
            {hasFilters ? "No matching payments" : "No payments recorded yet"}
          </p>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("");
                setPersonId("all");
                setMethod("all");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByMonth.map((grp) => (
            <section key={grp.cycle} className="space-y-2">
              <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <span>{formatCycle(grp.cycle)}</span>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums text-foreground/80">
                    {grp.items.length}
                  </span>
                </span>
                <span className="font-semibold tabular-nums text-foreground/80">{formatPeso(grp.total)}</span>
              </div>

              <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card shadow-xs">
                {grp.items.map((s) => {
                  const from = memberMap.get(s.from_member_id)?.display_name ?? "Member";
                  const to = memberMap.get(s.to_member_id)?.display_name ?? "Member";
                  const isIncoming = s.to_member_id === viewer.id;
                  const canDelete =
                    s.from_member_id === viewer.id ||
                    s.to_member_id === viewer.id ||
                    s.created_by_member_id === viewer.id;
                  return (
                    <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <PaymentMethodBadge method={s.method} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {from} → {to}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {s.method}
                            {s.settled_at ? ` · ${formatShortDate(manilaDateISO(s.settled_at))}` : ""}
                            {s.note ? ` · ${s.note}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className={cn(
                            "text-sm font-semibold tabular-nums",
                            isIncoming ? "text-positive" : "text-foreground",
                          )}
                        >
                          {isIncoming ? "+" : "-"}
                          {formatPeso(s.amount_centavos)}
                        </span>
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setConfirmDelete(s)}
                            aria-label="Remove payment"
                            className="relative size-9 text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-negative"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove recorded payment?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete
                ? `This will remove the ${formatPeso(confirmDelete.amount_centavos)} ${confirmDelete.method} payment from ${formatCycle(confirmDelete.cycle_month)}.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) handleDelete(confirmDelete.id);
                setConfirmDelete(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
