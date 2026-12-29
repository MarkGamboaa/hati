"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Check, CheckSquare, FilePenLine, HandCoins, Pencil, Repeat, Search, ShoppingBag, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { deleteExpense, generateMonthBills, setExpenseAmount, setExpensesStatusBatch, setExpenseStatus, updateExpense } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { SplitEditor } from "@/components/split-editor";
import { StatusBadge } from "@/components/status-badge";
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
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { PesoInput } from "@/components/ui/peso-input";
import { dateInCycle, formatCycle, formatShortDate, todayISO } from "@/lib/cycle";
import { centavosToInput, formatPeso, parsePeso, sumCentavos } from "@/lib/money";
import { isAllowanceExpense, type Expense, type Member, type RecurringTemplate, type SplitRule } from "@/lib/types";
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
      <PesoInput
        containerClassName="flex-1"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        placeholder="Enter bill amount"
        aria-label={`Amount for ${expense.title}`}
      />
      <Button type="submit" size="default" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

function inferSplitRule(expense: Expense): SplitRule {
  const splits = expense.expense_splits.filter((s) => s.owed_centavos > 0);
  if (splits.length === 1 && splits[0].owed_centavos === expense.total_centavos) {
    return { mode: "full", shares: [{ member_id: splits[0].member_id }] };
  }
  if (splits.length > 0) {
    const min = Math.min(...splits.map((s) => s.owed_centavos));
    const max = Math.max(...splits.map((s) => s.owed_centavos));
    if (max - min <= 1) {
      return { mode: "equal", shares: splits.map((s) => ({ member_id: s.member_id })) };
    }
    return { mode: "exact", shares: splits.map((s) => ({ member_id: s.member_id, value: s.owed_centavos })) };
  }
  return { mode: "equal", shares: [] };
}

function EditBillForm({
  bill,
  cycle,
  members,
  onClose,
}: {
  bill: Expense;
  cycle: string;
  members: Member[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(bill.title);
  const [amount, setAmount] = useState(centavosToInput(bill.total_centavos));
  const [payerId, setPayerId] = useState(bill.paid_by_member_id);
  const [category, setCategory] = useState<"one_off" | "recurring">(bill.category === "recurring" ? "recurring" : "one_off");
  const [dueDate, setDueDate] = useState(bill.due_date ?? "");
  const [notes, setNotes] = useState(bill.notes ?? "");
  const [split, setSplit] = useState<SplitRule>(() => inferSplitRule(bill));
  const [pending, startTransition] = useTransition();

  const totalCentavos = parsePeso(amount) ?? 0;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Add a title.");
      return;
    }
    if (totalCentavos <= 0) {
      toast.error("Enter an amount above ₱0.00.");
      return;
    }
    startTransition(async () => {
      const res = await updateExpense(bill.id, {
        title: title.trim(),
        total_centavos: totalCentavos,
        paid_by_member_id: payerId,
        cycle_month: cycle,
        expense_date: bill.expense_date,
        due_date: dueDate || null,
        category,
        split,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Updated ${title.trim()}`);
      onClose();
    });
  };

  return (
    <form onSubmit={save} className="space-y-4 pt-2">
      <div className="space-y-1.5">
        <Label htmlFor="edit-bill-title">What for?</Label>
        <Input id="edit-bill-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-11" required />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-bill-amount">Amount</Label>
          <PesoInput
            id="edit-bill-amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="font-semibold"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-bill-payer">Paid by</Label>
          <NativeSelect id="edit-bill-payer" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="edit-bill-type">Type</Label>
          <NativeSelect
            id="edit-bill-type"
            value={category}
            onChange={(e) => setCategory(e.target.value as "one_off" | "recurring")}
            className="min-w-0"
          >
            <option value="one_off">One-off</option>
            <option value="recurring">Monthly bill</option>
          </NativeSelect>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="edit-bill-due">Due date (optional)</Label>
          <Input
            id="edit-bill-due"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="h-11 w-full min-w-0 appearance-none"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Split</Label>
        <SplitEditor members={members} totalCentavos={totalCentavos} value={split} onChange={setSplit} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-bill-notes">Note (optional)</Label>
        <Input id="edit-bill-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note" className="h-11" />
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}

export function BillsView({ cycle, viewer, members, expenses, templates }: Props) {
  const searchParams = useSearchParams();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingBill, setEditingBill] = useState<Expense | null>(null);
  const [confirmDeleteBill, setConfirmDeleteBill] = useState<Expense | null>(null);
  const [generating, startGenerate] = useTransition();
  const [, startMutate] = useTransition();

  const today = todayISO();
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Only show recurring & one-off bills here (installments have their own tab).
  const baseBills = useMemo(() => expenses.filter((e) => e.category !== "installment"), [expenses]);

  const [optimisticBills, setOptimistic] = useOptimistic(
    baseBills,
    (
      state: Expense[],
      action:
        | { type: "status"; id: string; status: "paid" | "unpaid" }
        | { type: "statusBatch"; ids: string[]; status: "paid" | "unpaid" }
        | { type: "delete"; id: string },
    ) => {
      if (action.type === "delete") return state.filter((e) => e.id !== action.id);
      if (action.type === "statusBatch") {
        const set = new Set(action.ids);
        return state.map((e) => (set.has(e.id) ? { ...e, status: action.status } : e));
      }
      return state.map((e) => (e.id === action.id ? { ...e, status: action.status } : e));
    },
  );

  const missingTemplates = useMemo(() => {
    const existingKeys = new Set(
      expenses.filter((e) => e.template_id).map((e) => `${e.template_id}|${e.due_date ?? ""}`),
    );
    return templates.filter((t) => {
      if (!t.is_active) return false;
      const shares = t.default_splits_json?.shares ?? [];
      const involved = t.default_payer_id === viewer.id || shares.length === 0 || shares.some((s) => s.member_id === viewer.id);
      if (!involved) return false;
      const secondDay = t.default_splits_json?.second_day ?? null;
      const days = secondDay && secondDay !== t.billing_day ? [t.billing_day, secondDay] : [t.billing_day];
      return days.some((d) => !existingKeys.has(`${t.id}|${dateInCycle(cycle, d)}`));
    });
  }, [expenses, templates, viewer.id, cycle]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return optimisticBills.filter((e) => {
      if (filter === "draft" && e.status !== "draft") return false;
      if (filter === "recurring" && e.category !== "recurring") return false;
      if (filter === "one_off" && e.category !== "one_off") return false;
      if (unpaidOnly && e.status === "paid") return false;
      if (!q) return true;
      const payerName = memberMap.get(e.paid_by_member_id)?.display_name?.toLowerCase() ?? "";
      const splitMatch = e.expense_splits.some((s) =>
        (memberMap.get(s.member_id)?.display_name?.toLowerCase() ?? "").includes(q),
      );
      return (
        e.title.toLowerCase().includes(q) ||
        (e.notes?.toLowerCase().includes(q) ?? false) ||
        payerName.includes(q) ||
        splitMatch
      );
    });
  }, [optimisticBills, filter, unpaidOnly, query, memberMap]);

  const counts = useMemo(
    () => ({
      all: optimisticBills.length,
      recurring: optimisticBills.filter((e) => e.category === "recurring").length,
      one_off: optimisticBills.filter((e) => e.category === "one_off").length,
      draft: optimisticBills.filter((e) => e.status === "draft").length,
      unpaid: optimisticBills.filter((e) => e.status !== "paid").length,
    }),
    [optimisticBills],
  );

  const groupedBills = useMemo(() => {
    const classify = (b: Expense): string => {
      if (b.status === "draft") return "Draft";
      const nonZero = b.expense_splits.filter((s) => s.owed_centavos > 0);
      if (nonZero.length <= 1) return "Full";
      const amounts = nonZero.map((s) => s.owed_centavos);
      const isEven = Math.max(...amounts) - Math.min(...amounts) <= 1;
      if (isEven && nonZero.length === 2) return "50/50";
      if (isEven) return `${nonZero.length}-way`;
      return "Custom";
    };
    const rank = (tag: string) => {
      if (tag === "Draft") return 0;
      if (tag === "Full") return 1;
      if (tag === "50/50") return 2;
      if (tag.endsWith("-way")) return 3;
      return 4;
    };

    const buckets = new Map<string, Expense[]>();
    for (const b of filtered) {
      const tag = classify(b);
      const list = buckets.get(tag) ?? [];
      list.push(b);
      buckets.set(tag, list);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([tag, items]) => ({
        tag,
        items,
        total: sumCentavos(items.filter((i) => i.status !== "draft").map((i) => i.total_centavos)),
      }));
  }, [filtered]);

  const selectableBills = useMemo(
    () =>
      filtered.filter(
        (b) => b.status !== "draft" && (b.created_by_member_id === viewer.id || b.paid_by_member_id === viewer.id),
      ),
    [filtered, viewer.id],
  );

  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => selectableBills.some((b) => b.id === id)),
    [selectedIds, selectableBills],
  );

  const selectedBills = useMemo(
    () => selectableBills.filter((b) => activeSelectedIds.includes(b.id)),
    [selectableBills, activeSelectedIds],
  );

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };

  const handleBatchStatus = (status: "paid" | "unpaid") => {
    if (activeSelectedIds.length === 0) return;
    const ids = [...activeSelectedIds];
    exitSelectMode();
    startMutate(async () => {
      setOptimistic({ type: "statusBatch", ids, status });
      const res = await setExpensesStatusBatch(ids, status);
      if (!res.ok) toast.error(res.error);
      else {
        const n = res.data?.updated ?? ids.length;
        toast.success(`Marked ${n} ${n === 1 ? "item" : "items"} as ${status}`);
      }
    });
  };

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

  const executeDelete = (bill: Expense) => {
    startMutate(async () => {
      setOptimistic({ type: "delete", id: bill.id });
      const res = await deleteExpense(bill.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Deleted ${bill.title}`);
    });
  };

  const handleDelete = (bill: Expense) => {
    if (bill.status === "paid") {
      setConfirmDeleteBill(bill);
      return;
    }
    executeDelete(bill);
  };

  const tabs: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "one_off", label: "Expenses" },
    { id: "recurring", label: "Bills" },
    ...(counts.draft > 0 || filter === "draft" ? [{ id: "draft" as const, label: "Draft" }] : []),
  ];

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">Expenses</h1>
        <MonthSwitcher cycle={cycle} />
      </header>

      {missingTemplates.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-amber-500/25 bg-amber-50/80 px-4 py-3.5 dark:border-amber-400/20 dark:bg-amber-950/25">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Monthly bills ready</p>
            <p className="truncate text-sm font-semibold text-foreground">
              {missingTemplates.map((t) => t.title).join(", ")}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleGenerate}
            disabled={generating}
            className="h-9 shrink-0 rounded-full bg-amber-600 text-white hover:bg-amber-700"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{generating ? "Creating…" : "Generate"}</span>
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div
          role="tablist"
          aria-label="Filter expenses"
          className={cn(
            "grid gap-1 rounded-xl bg-muted p-1 md:inline-grid md:w-auto",
            tabs.length === 4 ? "grid-cols-4 md:min-w-88" : "grid-cols-3 md:min-w-72",
          )}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={filter === t.id}
              onClick={() => setFilter(t.id)}
              className={cn(
                "h-9 rounded-lg text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === t.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {counts[t.id] > 0 && <span className="ml-1 opacity-60 tabular-nums">{counts[t.id]}</span>}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 md:w-56 md:flex-initial">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search expenses…"
              aria-label="Search expenses"
              className="h-9 rounded-xl bg-card pl-8 pr-8 text-xs"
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
          <button
            type="button"
            aria-pressed={unpaidOnly}
            onClick={() => setUnpaidOnly((v) => !v)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors",
              unpaidOnly
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <span>Unpaid</span>
            {counts.unpaid > 0 && <span className="tabular-nums opacity-75">{counts.unpaid}</span>}
          </button>
          {selectableBills.length > 0 && (
            <button
              type="button"
              aria-pressed={selectMode}
              onClick={() => {
                if (selectMode) exitSelectMode();
                else setSelectMode(true);
              }}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors",
                selectMode
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <CheckSquare className="size-3.5" aria-hidden="true" />
              <span>{selectMode ? "Done" : "Select"}</span>
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="space-y-2 rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            {query.trim() || unpaidOnly ? "No matching expenses" : `No expenses for ${formatCycle(cycle)}`}
          </p>
          {query.trim() || unpaidOnly ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("");
                setUnpaidOnly(false);
              }}
            >
              Clear filters
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Tap + to add an expense, or set up recurring bills in Settings.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedBills.map((grp) => (
            <section key={grp.tag} className="space-y-2">
              <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <span>{grp.tag}</span>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums text-foreground/80">
                    {grp.items.length}
                  </span>
                </span>
                {grp.tag !== "Draft" && (
                  <span className="font-semibold tabular-nums text-foreground/80">{formatPeso(grp.total)}</span>
                )}
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card shadow-xs">
                {grp.items.map((bill) => {
            const payer = memberMap.get(bill.paid_by_member_id)?.display_name ?? "Member";
            const isOverdue = bill.status !== "draft" && bill.status !== "paid" && bill.due_date !== null && today > bill.due_date;
            const canToggle =
              bill.status !== "draft" &&
              (bill.created_by_member_id === viewer.id || bill.paid_by_member_id === viewer.id);
            const canDelete = bill.created_by_member_id === viewer.id || bill.paid_by_member_id === viewer.id;
            const isAllowance = isAllowanceExpense(bill);
            const CategoryIcon =
              bill.status === "draft"
                ? FilePenLine
                : isAllowance
                  ? HandCoins
                  : bill.category === "recurring"
                    ? Repeat
                    : ShoppingBag;
            const categoryTone =
              bill.status === "draft"
                ? "bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300"
                : isAllowance
                  ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300"
                  : bill.category === "recurring"
                    ? "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300"
                    : "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300";
            const isSelected = selectMode && activeSelectedIds.includes(bill.id);
            return (
              <div
                key={bill.id}
                role={selectMode && canToggle ? "checkbox" : undefined}
                aria-checked={selectMode && canToggle ? isSelected : undefined}
                tabIndex={selectMode && canToggle ? 0 : undefined}
                onClick={selectMode && canToggle ? () => toggleSelectId(bill.id) : undefined}
                onKeyDown={
                  selectMode && canToggle
                    ? (e) => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          toggleSelectId(bill.id);
                        }
                      }
                    : undefined
                }
                className={cn(
                  "space-y-2.5 px-4 py-4 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  selectMode && canToggle ? "cursor-pointer" : "",
                  isSelected ? "bg-primary/8" : "hover:bg-muted/25",
                )}
              >
                {/* Top row: Category icon badge + Title + status on left, total amount on right */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {selectMode && canToggle ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors",
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-transparent",
                        )}
                      >
                        <Check className="size-3.5" strokeWidth={2.5} />
                      </span>
                    ) : (
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", categoryTone)}>
                        <CategoryIcon className="size-4" aria-hidden="true" />
                      </span>
                    )}
                    <span className="truncate text-sm font-semibold text-foreground">{bill.title}</span>
                    <StatusBadge status={isOverdue ? "overdue" : bill.status} />
                  </div>
                  <span className="font-display shrink-0 text-base font-bold tabular-nums text-foreground">
                    {bill.status === "draft" ? "—" : formatPeso(bill.total_centavos)}
                  </span>
                </div>

                {/* Middle row: Payer + due date + neat non-wrapping split chips */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs text-muted-foreground">
                      Paid by <span className="text-foreground/90">{payer}</span>
                      {bill.due_date ? ` · Due ${formatShortDate(bill.due_date)}` : ""}
                    </p>
                    {bill.expense_splits.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {bill.expense_splits.map((s) => (
                          <span
                            key={s.member_id}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-muted/70 px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground"
                          >
                            <span className="text-foreground/85">{memberMap.get(s.member_id)?.display_name ?? "?"}</span>
                            <span>{formatPeso(s.owed_centavos)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    {bill.notes && <p className="text-xs text-muted-foreground">{bill.notes}</p>}
                  </div>

                  {!selectMode && (canToggle || canDelete) && (
                    <div className="flex shrink-0 items-center gap-1">
                      {canToggle && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-pressed={bill.status === "paid"}
                            aria-label={bill.status === "paid" ? `Mark ${bill.title} as unpaid` : `Mark ${bill.title} as paid`}
                            title={bill.status === "paid" ? "Mark unpaid" : "Mark paid"}
                            onClick={() => togglePaid(bill)}
                            className={cn(
                              "relative size-9 after:absolute after:-inset-1 after:content-['']",
                              bill.status === "paid"
                                ? "bg-positive-subtle text-positive hover:bg-positive-subtle/80 hover:text-positive"
                                : "border border-border text-muted-foreground hover:border-positive/40 hover:bg-positive-subtle hover:text-positive",
                            )}
                          >
                            <Check className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setEditingBill(bill)}
                            aria-label={`Edit ${bill.title}`}
                            className="relative size-9 text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-foreground"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </Button>
                        </>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDelete(bill)}
                          aria-label={`Delete ${bill.title}`}
                          className="relative size-9 text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-negative"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {bill.status === "draft" && <DraftAmountRow expense={bill} />}
              </div>
            );
          })}
              </div>
            </section>
          ))}
        </div>
      )}

      {selectMode && (
        <div className="fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[45] mx-auto flex max-w-lg items-center justify-between gap-2 rounded-2xl border border-border bg-card/95 px-3.5 py-2.5 shadow-lg backdrop-blur-md md:bottom-6 md:left-68 md:right-8 md:max-w-xl">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="font-semibold tabular-nums text-foreground">
              {activeSelectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => {
                const unpaidIds = selectableBills.filter((b) => b.status !== "paid").map((b) => b.id);
                const target = unpaidIds.length > 0 ? unpaidIds : selectableBills.map((b) => b.id);
                const allPicked = target.every((id) => activeSelectedIds.includes(id));
                setSelectedIds(allPicked ? [] : target);
              }}
              className="min-h-9 truncate px-1.5 font-medium text-primary hover:underline"
            >
              {(() => {
                const unpaidIds = selectableBills.filter((b) => b.status !== "paid").map((b) => b.id);
                const target = unpaidIds.length > 0 ? unpaidIds : selectableBills.map((b) => b.id);
                const allPicked = target.length > 0 && target.every((id) => activeSelectedIds.includes(id));
                if (allPicked) return "Clear";
                return unpaidIds.length > 0 ? `All unpaid (${unpaidIds.length})` : "Select all";
              })()}
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {selectedBills.some((b) => b.status === "paid") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-3 text-xs"
                onClick={() => handleBatchStatus("unpaid")}
              >
                Unpay
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={activeSelectedIds.length === 0}
              className="h-9 rounded-full px-3.5 text-xs"
              onClick={() => handleBatchStatus("paid")}
            >
              <Check className="size-3.5" aria-hidden="true" />
              <span>Mark paid</span>
            </Button>
          </div>
        </div>
      )}

      <Drawer open={editingBill !== null} onOpenChange={(open) => !open && setEditingBill(null)}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>{editingBill?.category === "recurring" ? "Edit bill" : "Edit expense"}</DrawerTitle>
              <DrawerDescription className="sr-only">
                Update the title, amount, payer, due date, or split assignment.
              </DrawerDescription>
            </DrawerHeader>
            {editingBill && (
              <EditBillForm
                key={editingBill.id}
                bill={editingBill}
                cycle={cycle}
                members={members}
                onClose={() => setEditingBill(null)}
              />
            )}
          </div>
        </DrawerContent>
      </Drawer>
      <AlertDialog open={confirmDeleteBill !== null} onOpenChange={(open) => !open && setConfirmDeleteBill(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteBill?.category === "recurring" ? "Delete paid bill?" : "Delete paid expense?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDeleteBill?.title} is marked Paid. Deleting it won&apos;t remove recorded payments under Home.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDeleteBill) executeDelete(confirmDeleteBill);
                setConfirmDeleteBill(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
