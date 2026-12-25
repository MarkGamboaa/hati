"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { Check, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteExpense, generateMonthBills, setExpenseAmount, setExpenseStatus } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCycle, formatShortDate, todayISO } from "@/lib/cycle";
import { formatPeso, parsePeso } from "@/lib/money";
import type { Expense, Member, RecurringTemplate } from "@/lib/types";
import { cn } from "@/lib/utils";

type Filter = "all" | "recurring" | "one_off" | "draft";

type Props = {
  cycle: string;
  viewer: Member;
  members: Member[];
  expenses: Expense[];
  templates: RecurringTemplate[];
};

function DraftAmountRow({ expense }: { expense: Expense }) {
  const [val, setVal] = useState("");
  const [pending, startTransition] = useTransition();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parsePeso(val);
    if (!parsed || parsed <= 0) {
      toast.error("Enter an amount above ₱0.00.");
      return;
    }
    startTransition(async () => {
      const res = await setExpenseAmount(expense.id, parsed);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Saved ${expense.title} (${formatPeso(parsed)})`);
    });
  };

  return (
    <form onSubmit={save} className="mt-3 flex items-center gap-2">
      <div className="relative flex-1">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
        <Input
          type="text"
          inputMode="decimal"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder="Enter bill amount"
          className="h-11 pl-7 tabular-nums"
          aria-label={`Amount for ${expense.title}`}
        />
      </div>
      <Button type="submit" size="default" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function BillsView({ cycle, viewer, members, expenses, templates }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [generating, startGenerate] = useTransition();
  const [mutating, startMutate] = useTransition();

  const today = todayISO();
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Only show recurring & one-off bills here (installments have their own tab).
  const baseBills = useMemo(() => expenses.filter((e) => e.category !== "installment"), [expenses]);

  const [optimisticBills, setOptimistic] = useOptimistic(
    baseBills,
    (state: Expense[], action: { type: "status"; id: string; status: "paid" | "unpaid" } | { type: "delete"; id: string }) => {
      if (action.type === "delete") return state.filter((e) => e.id !== action.id);
      return state.map((e) => (e.id === action.id ? { ...e, status: action.status } : e));
    },
  );

  const missingTemplates = useMemo(() => {
    const existingIds = new Set(expenses.map((e) => e.template_id).filter(Boolean));
    return templates.filter((t) => t.is_active && !existingIds.has(t.id));
  }, [expenses, templates]);

  const filtered = useMemo(() => {
    if (filter === "all") return optimisticBills;
    if (filter === "draft") return optimisticBills.filter((e) => e.status === "draft");
    return optimisticBills.filter((e) => e.category === filter);
  }, [optimisticBills, filter]);

  const counts = useMemo(
    () => ({
      all: optimisticBills.length,
      recurring: optimisticBills.filter((e) => e.category === "recurring").length,
      one_off: optimisticBills.filter((e) => e.category === "one_off").length,
      draft: optimisticBills.filter((e) => e.status === "draft").length,
    }),
    [optimisticBills],
  );

  const handleGenerate = () => {
    startGenerate(async () => {
      const res = await generateMonthBills(cycle);
      if (!res.ok) toast.error(res.error);
      else if (res.data?.created) toast.success(`Created ${res.data.created} bill draft${res.data.created === 1 ? "" : "s"}`);
      else toast.info("All monthly bills are already created.");
    });
  };

  const togglePaid = (bill: Expense) => {
    if (bill.status === "draft") return;
    const next = bill.status === "paid" ? "unpaid" : "paid";
    startMutate(async () => {
      setOptimistic({ type: "status", id: bill.id, status: next });
      const res = await setExpenseStatus(bill.id, next);
      if (!res.ok) toast.error(res.error);
    });
  };

  const handleDelete = (bill: Expense) => {
    startMutate(async () => {
      setOptimistic({ type: "delete", id: bill.id });
      const res = await deleteExpense(bill.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Deleted ${bill.title}`);
    });
  };

  const tabs: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "recurring", label: "Recurring" },
    { id: "one_off", label: "One-Off" },
    { id: "draft", label: "Draft" },
  ];

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">Bills</h1>
          <p className="text-xs text-muted-foreground">Recurring &amp; shared expenses</p>
        </div>
        <MonthSwitcher cycle={cycle} />
      </header>

      {missingTemplates.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              {missingTemplates.length} recurring bill{missingTemplates.length === 1 ? "" : "s"} ready
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {missingTemplates.map((t) => t.title).join(", ")}
            </p>
          </div>
          <Button type="button" size="sm" onClick={handleGenerate} disabled={generating} className="shrink-0">
            <Sparkles className="size-3.5" />
            <span>{generating ? "Creating…" : "Generate Month's Bills"}</span>
          </Button>
        </div>
      )}

      <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={cn(
              "h-9 rounded-lg text-xs font-medium transition-colors",
              filter === t.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {counts[t.id] > 0 && <span className="ml-1 opacity-60 tabular-nums">{counts[t.id]}</span>}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">No bills here for {formatCycle(cycle)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {filter === "draft"
              ? "All monthly bill amounts are filled in."
              : "Tap + below to log a shared expense, or generate recurring bills."}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((bill) => {
            const payer = memberMap.get(bill.paid_by_member_id)?.display_name ?? "Member";
            const isOverdue = bill.status !== "draft" && bill.status !== "paid" && bill.due_date !== null && today > bill.due_date;
            const canToggle =
              bill.status !== "draft" &&
              (viewer.role === "owner" || bill.created_by_member_id === viewer.id || bill.paid_by_member_id === viewer.id);
            const canDelete = viewer.role === "owner" || bill.created_by_member_id === viewer.id;
            const splitSummary = bill.expense_splits
              .map((s) => `${memberMap.get(s.member_id)?.display_name ?? "?"} ${formatPeso(s.owed_centavos)}`)
              .join(" · ");

            return (
              <div key={bill.id} className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{bill.title}</span>
                      <StatusBadge status={isOverdue ? "overdue" : bill.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Paid by {payer}
                      {bill.due_date ? ` · Due ${formatShortDate(bill.due_date)}` : ""}
                    </p>
                    {splitSummary && <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">{splitSummary}</p>}
                    {bill.notes && <p className="mt-1 text-xs text-muted-foreground italic">{bill.notes}</p>}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-base font-semibold tabular-nums text-foreground">
                      {bill.status === "draft" ? "Draft" : formatPeso(bill.total_centavos)}
                    </span>
                    <div className="flex items-center gap-1">
                      {canToggle && (
                        <Button
                          type="button"
                          variant={bill.status === "paid" ? "secondary" : "outline"}
                          size="xs"
                          disabled={mutating}
                          onClick={() => togglePaid(bill)}
                          className="h-8 px-2.5"
                        >
                          <Check className="size-3.5" />
                          <span>{bill.status === "paid" ? "Paid" : "Mark paid"}</span>
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={mutating}
                          onClick={() => handleDelete(bill)}
                          aria-label={`Delete ${bill.title}`}
                          className="h-8 w-8 text-muted-foreground hover:text-negative"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {bill.status === "draft" && <DraftAmountRow expense={bill} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
