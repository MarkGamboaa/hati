"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { Check, ChevronDown, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteInstallmentPlan, setExpenseStatus, setInstallmentPaidCount, updateInstallmentPlan } from "@/app/actions";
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
import { Progress } from "@/components/ui/progress";
import { compareCycles, dateInCycle, formatCycle, formatShortDate, ordinal, todayISO } from "@/lib/cycle";
import { centavosToInput, formatPeso, parsePeso, sliceInstallments, sumCentavos } from "@/lib/money";
import type { BillingAccount, Expense, InstallmentPlan, Member, SplitRule } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  cycle: string;
  viewer: Member;
  members: Member[];
  accounts: BillingAccount[];
  plans: InstallmentPlan[];
  slices: Expense[];
};

function EditInstallmentForm({
  plan,
  members,
  accounts,
  onClose,
}: {
  plan: InstallmentPlan;
  members: Member[];
  accounts: BillingAccount[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(plan.title);
  const [principal, setPrincipal] = useState(centavosToInput(plan.principal_centavos));
  const [fee, setFee] = useState(plan.fee_centavos > 0 ? centavosToInput(plan.fee_centavos) : "");
  const [payerId, setPayerId] = useState(plan.paid_by_member_id);
  const [accountId, setAccountId] = useState(
    plan.billing_account_id && accounts.some((a) => a.id === plan.billing_account_id)
      ? plan.billing_account_id
      : (accounts[0]?.id ?? ""),
  );
  const [split, setSplit] = useState<SplitRule>(plan.split_json);
  const [pending, startTransition] = useTransition();

  const principalCentavos = parsePeso(principal) ?? 0;
  const feeCentavos = fee.trim() ? parsePeso(fee) ?? 0 : 0;
  const totalCentavos = principalCentavos + feeCentavos;
  const firstSlice = totalCentavos > 0 ? sliceInstallments(totalCentavos, plan.term_months)[0] : 0;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Add the item or order name.");
      return;
    }
    if (principalCentavos <= 0) {
      toast.error("Enter a price above ₱0.00.");
      return;
    }
    startTransition(async () => {
      const res = await updateInstallmentPlan(plan.id, {
        title: title.trim(),
        principal_centavos: principalCentavos,
        fee_centavos: feeCentavos,
        paid_by_member_id: payerId,
        billing_account_id: accountId || null,
        split,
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
        <Label htmlFor="edit-inst-title">Item or order name</Label>
        <Input id="edit-inst-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-11" required />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-inst-price">Total price</Label>
          <PesoInput
            id="edit-inst-price"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            className="font-semibold"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-inst-fee">Interest / fee</Label>
          <PesoInput
            id="edit-inst-fee"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
            placeholder="0.00"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-inst-payer">Paid by</Label>
          <NativeSelect id="edit-inst-payer" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {accounts.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="edit-inst-account">Billing account</Label>
            <NativeSelect id="edit-inst-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.due_day ? ` (due ${ordinal(a.due_day)})` : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <Label>Split assignment</Label>
        <SplitEditor members={members} totalCentavos={firstSlice} value={split} onChange={setSplit} />
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}

export function InstallmentsView({ cycle, viewer, members, accounts, plans, slices }: Props) {
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<InstallmentPlan | null>(null);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState<InstallmentPlan | null>(null);
  const [, startTransition] = useTransition();
  const today = todayISO();

  const [optimisticSlices, setOptimisticSlices] = useOptimistic(
    slices,
    (
      state: Expense[],
      action:
        | { type: "status"; id: string; status: "paid" | "unpaid" }
        | { type: "paidCount"; planId: string; paidCount: number }
        | { type: "deletePlan"; planId: string },
    ) => {
      if (action.type === "deletePlan") return state.filter((s) => s.installment_group_id !== action.planId);
      if (action.type === "paidCount") {
        return state.map((s) =>
          s.installment_group_id === action.planId
            ? { ...s, status: (s.installment_no ?? 0) <= action.paidCount ? "paid" : "unpaid" }
            : s,
        );
      }
      return state.map((s) => (s.id === action.id ? { ...s, status: action.status } : s));
    },
  );

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const cycleAccounts = useMemo(
    () => accounts.filter((a) => a.cutoff_day !== null || a.due_day !== null || /spay|card|credit|loan|bank/i.test(a.name)),
    [accounts],
  );
  const dropdownAccounts = cycleAccounts.length > 0 ? cycleAccounts : accounts;
  const hasUnassigned = useMemo(() => plans.some((p) => !p.billing_account_id), [plans]);
  const selectedAccount = accountFilter !== "all" && accountFilter !== "__unassigned__"
    ? accountMap.get(accountFilter) ?? null
    : null;

  const filteredSlices = useMemo(() => {
    if (accountFilter === "all") return optimisticSlices;
    if (accountFilter === "__unassigned__") return optimisticSlices.filter((s) => !s.billing_account_id);
    return optimisticSlices.filter((s) => s.billing_account_id === accountFilter);
  }, [optimisticSlices, accountFilter]);

  // Payer sees the full SPayLater bill they owe; split participants see their own share.
  const amountForViewer = useMemo(
    () => (s: Expense) =>
      s.paid_by_member_id === viewer.id
        ? s.total_centavos
        : (s.expense_splits.find((sp) => sp.member_id === viewer.id)?.owed_centavos ?? 0),
    [viewer.id],
  );

  const thisMonthTotal = useMemo(
    () => sumCentavos(filteredSlices.filter((s) => s.cycle_month === cycle).map(amountForViewer)),
    [filteredSlices, cycle, amountForViewer],
  );

  const remainingTotal = useMemo(
    () =>
      sumCentavos(
        filteredSlices
          .filter((s) => s.status !== "paid" && compareCycles(s.cycle_month, cycle) >= 0)
          .map(amountForViewer),
      ),
    [filteredSlices, cycle, amountForViewer],
  );

  const planCards = useMemo(() => {
    const byPlan = new Map<string, Expense[]>();
    for (const s of optimisticSlices) {
      if (!s.installment_group_id) continue;
      const arr = byPlan.get(s.installment_group_id) ?? [];
      arr.push(s);
      byPlan.set(s.installment_group_id, arr);
    }

    return plans
      .filter((plan) => {
        if (accountFilter === "all") return true;
        if (accountFilter === "__unassigned__") return !plan.billing_account_id;
        return plan.billing_account_id === accountFilter;
      })
      .map((plan) => {
        const planSlices = (byPlan.get(plan.id) ?? []).sort((a, b) => (a.installment_no ?? 0) - (b.installment_no ?? 0));
        if (planSlices.length === 0) return null;
        const paidCount = planSlices.filter((s) => s.status === "paid").length;
        const currentSlice = planSlices.find((s) => s.cycle_month === cycle) ?? null;
        const remaining = sumCentavos(planSlices.filter((s) => s.status !== "paid").map(amountForViewer));
        const total = sumCentavos(planSlices.map(amountForViewer));
        const assigneeLabels = (currentSlice ?? planSlices[0]).expense_splits.map(
          (sp) => memberMap.get(sp.member_id)?.display_name ?? "Member",
        );
        return {
          plan,
          slices: planSlices,
          paidCount,
          currentSlice,
          remaining,
          total,
          completed: paidCount >= plan.term_months,
          assigneeLabel: assigneeLabels.length === 1 ? assigneeLabels[0] : assigneeLabels.join(" + "),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [plans, optimisticSlices, accountFilter, cycle, memberMap, amountForViewer]);

  const activePlans = planCards.filter((p) => !p.completed);
  const completedPlans = planCards.filter((p) => p.completed);

  const toggleSlice = (slice: Expense) => {
    const next = slice.status === "paid" ? "unpaid" : "paid";
    startTransition(async () => {
      setOptimisticSlices({ type: "status", id: slice.id, status: next });
      const res = await setExpenseStatus(slice.id, next);
      if (!res.ok) toast.error(res.error);
    });
  };

  const changePaidCount = (plan: InstallmentPlan, nextCount: number) => {
    const clamped = Math.max(0, Math.min(plan.term_months, nextCount));
    startTransition(async () => {
      setOptimisticSlices({ type: "paidCount", planId: plan.id, paidCount: clamped });
      const res = await setInstallmentPaidCount(plan.id, clamped);
      if (!res.ok) toast.error(res.error);
    });
  };

  const handleDeletePlan = (plan: InstallmentPlan) => {
    startTransition(async () => {
      setOptimisticSlices({ type: "deletePlan", planId: plan.id });
      const res = await deleteInstallmentPlan(plan.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Deleted ${plan.title}`);
    });
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">Plans</h1>
        <MonthSwitcher cycle={cycle} />
      </header>

      {dropdownAccounts.length > 0 && (
        <div
          role="group"
          aria-label="Filter by billing cycle"
          className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
        >
          <button
            type="button"
            aria-pressed={accountFilter === "all"}
            onClick={() => setAccountFilter("all")}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              accountFilter === "all"
                ? "bg-foreground text-background shadow-xs"
                : "border border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <span>All</span>
            <span className="tabular-nums opacity-70">{plans.length}</span>
          </button>
          {dropdownAccounts.map((a) => {
            const active = accountFilter === a.id;
            const count = plans.filter((p) => p.billing_account_id === a.id).length;
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={active}
                onClick={() => setAccountFilter(active ? "all" : a.id)}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-foreground text-background shadow-xs"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{a.name}</span>
                <span className="tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
          {hasUnassigned && (
            <button
              type="button"
              aria-pressed={accountFilter === "__unassigned__"}
              onClick={() => setAccountFilter(accountFilter === "__unassigned__" ? "all" : "__unassigned__")}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                accountFilter === "__unassigned__"
                  ? "bg-foreground text-background shadow-xs"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Other</span>
            </button>
          )}
        </div>
      )}

      {/* Electric Violet Summary Card */}
      <section className="hati-hero-violet rounded-3xl p-6 text-white">
        <div className="relative z-10 flex flex-wrap items-baseline gap-x-10 gap-y-4">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              <span className="size-1.5 rounded-full bg-sky-300" aria-hidden="true" />
              {formatCycle(cycle)}
            </p>
            <p className="font-display mt-2 text-3xl font-extrabold tracking-[-0.03em] tabular-nums text-white md:text-4xl">
              {formatPeso(thisMonthTotal)}
            </p>
          </div>
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
              <span className="size-1.5 rounded-full bg-amber-300" aria-hidden="true" />
              Remaining
            </p>
            <p className="font-display mt-2 text-3xl font-extrabold tracking-[-0.03em] tabular-nums text-violet-100 md:text-4xl">
              {formatPeso(remainingTotal)}
            </p>
          </div>
        </div>
        {selectedAccount && (
          <div className="relative z-10 mt-4 border-t border-white/15 pt-3 text-xs text-violet-100/85">
            <span className="font-semibold text-white">{selectedAccount.name}</span>
            {selectedAccount.cutoff_day ? ` · Cut-off ${ordinal(selectedAccount.cutoff_day)}` : ""}
            {selectedAccount.due_day ? ` · Due ${ordinal(selectedAccount.due_day)}` : ""}
          </div>
        )}
      </section>

      {activePlans.length === 0 ? (
        <div className="space-y-1.5 rounded-3xl border border-dashed border-border px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            {selectedAccount ? `No active plans under ${selectedAccount.name}` : "No active installments"}
          </p>
          <p className="text-xs text-muted-foreground">
            Tap Split something to track a multi-month SPayLater, MariBank, or credit card installment plan.
          </p>
        </div>
      ) : (
        <section className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">
          {activePlans.map(({ plan, slices: planSlices, paidCount, currentSlice, remaining }) => {
            const acct = plan.billing_account_id ? accountMap.get(plan.billing_account_id) : null;
            const pct = Math.round((paidCount / plan.term_months) * 100);
            const displaySlice = currentSlice ?? planSlices[planSlices.length - 1];
            const sliceAmount = amountForViewer(displaySlice);
            const isShared = displaySlice.expense_splits.length > 1;
            const isPayer = plan.paid_by_member_id === viewer.id;
            const nextUnpaid = planSlices.find((s) => s.status !== "paid") ?? currentSlice ?? planSlices[planSlices.length - 1];
            const nextDueISO = acct?.due_day
              ? dateInCycle(nextUnpaid.cycle_month, acct.due_day)
              : nextUnpaid.due_date ?? null;
            const currentDueISO =
              currentSlice && acct?.due_day
                ? dateInCycle(currentSlice.cycle_month, acct.due_day)
                : currentSlice?.due_date ?? null;
            const formatPaddedDate = (iso: string) => {
              const label = formatShortDate(iso);
              const [mon, day] = label.split(" ");
              return `${mon} ${day.padStart(2, "0")}`;
            };
            const dueLabel = nextDueISO ? `Due ${formatPaddedDate(nextDueISO)}` : null;
            const sliceOverdue =
              currentSlice !== null &&
              currentSlice.status !== "paid" &&
              currentDueISO !== null &&
              today > currentDueISO;
            const canManage =
              plan.paid_by_member_id === viewer.id || planSlices[0]?.created_by_member_id === viewer.id;
            const canToggle = currentSlice !== null && canManage;
            const canDelete = canManage;
            const isExpanded = expandedId === plan.id;

            const metaParts = [acct?.name, dueLabel].filter(Boolean);

            return (
              <div key={plan.id} className="rounded-3xl border border-border/80 bg-card p-5 shadow-xs">
                {/* Row 1: Title + status on left, clean monthly amount on right */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2 className="truncate text-sm font-semibold text-foreground">{plan.title}</h2>
                    {currentSlice && <StatusBadge status={sliceOverdue ? "overdue" : currentSlice.status} />}
                  </div>
                  <div className="shrink-0 text-right leading-none">
                    <span className="text-base font-semibold tabular-nums text-foreground">{formatPeso(sliceAmount)}</span>
                    <span className="ml-0.5 text-[11px] text-muted-foreground">/mo</span>
                  </div>
                </div>

                {/* Row 2: Bound account + due date */}
                <p className="mt-1 text-xs text-muted-foreground">{metaParts.join(" · ")}</p>

                {/* Row 3: Split breakdown chips (only when shared, or single assignee for payer) */}
                {(isShared || (isPayer && displaySlice.expense_splits.length === 1 && displaySlice.expense_splits[0].member_id !== viewer.id)) && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {displaySlice.expense_splits.map((sp) => (
                      <span
                        key={sp.member_id}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-muted/70 px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground"
                      >
                        <span className="text-foreground/85">{memberMap.get(sp.member_id)?.display_name ?? "?"}</span>
                        <span>{formatPeso(sp.owed_centavos)}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Row 4: Progress */}
                <div className="mt-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      {canManage && (
                        <button
                          type="button"
                          disabled={paidCount <= 0}
                          onClick={() => changePaidCount(plan, paidCount - 1)}
                          aria-label={`Decrease paid months for ${plan.title}`}
                          className="relative inline-flex size-7 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground transition-colors outline-none after:absolute after:-inset-1.5 after:content-[''] hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
                        >
                          <Minus className="size-3" aria-hidden="true" />
                        </button>
                      )}
                      <span className="font-medium tabular-nums text-foreground">
                        {paidCount} of {plan.term_months} paid
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          disabled={paidCount >= plan.term_months}
                          onClick={() => changePaidCount(plan, paidCount + 1)}
                          aria-label={`Increase paid months for ${plan.title}`}
                          className="relative inline-flex size-7 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground transition-colors outline-none after:absolute after:-inset-1.5 after:content-[''] hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
                        >
                          <Plus className="size-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <span className="tabular-nums text-muted-foreground">{formatPeso(remaining)} left</span>
                  </div>
                  <Progress value={pct} className="h-2 bg-violet-500/15 [&_[data-slot=progress-indicator]]:bg-gradient-to-r [&_[data-slot=progress-indicator]]:from-violet-600 [&_[data-slot=progress-indicator]]:to-fuchsia-500" />
                </div>

                {/* Row 5: Quiet schedule toggle & payer actions */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : plan.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-md px-1 -ml-1 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>
                      {currentSlice
                        ? `${formatCycle(cycle)} (${currentSlice.installment_no}/${currentSlice.installment_total})`
                        : "Schedule"}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </button>
                  <div className="flex items-center gap-1">
                    {currentSlice && canToggle && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-pressed={currentSlice.status === "paid"}
                        aria-label={
                          currentSlice.status === "paid"
                            ? `Mark ${plan.title} for ${formatCycle(cycle)} as unpaid`
                            : `Mark ${plan.title} for ${formatCycle(cycle)} as paid`
                        }
                        title={currentSlice.status === "paid" ? "Mark unpaid" : "Mark paid"}
                        onClick={() => toggleSlice(currentSlice)}
                        className={cn(
                          "relative size-9 after:absolute after:-inset-1 after:content-['']",
                          currentSlice.status === "paid"
                            ? "bg-positive-subtle text-positive hover:bg-positive-subtle/80 hover:text-positive"
                            : "border border-border text-muted-foreground hover:border-positive/40 hover:bg-positive-subtle hover:text-positive",
                        )}
                      >
                        <Check className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditingPlan(plan)}
                        aria-label={`Edit ${plan.title}`}
                        className="relative size-9 text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-foreground"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setConfirmDeletePlan(plan)}
                        aria-label={`Delete ${plan.title}`}
                        className="relative size-9 text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-negative"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 divide-y divide-border rounded-xl border border-border bg-muted/30">
                    {planSlices.map((s) => {
                      const sliceDue = acct?.due_day ? dateInCycle(s.cycle_month, acct.due_day) : s.due_date;
                      return (
                      <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-medium tabular-nums text-muted-foreground">
                            {s.installment_no}/{s.installment_total}
                          </span>
                          <span className="text-foreground">
                            {sliceDue ? formatShortDate(sliceDue) : formatCycle(s.cycle_month)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium tabular-nums text-foreground">{formatPeso(amountForViewer(s))}</span>
                          {canManage ? (
                            <Button
                              type="button"
                              variant={s.status === "paid" ? "secondary" : "outline"}
                              size="xs"
                              onClick={() => toggleSlice(s)}
                              className="h-8 px-2.5 text-[11px]"
                            >
                              {s.status === "paid" ? "Paid" : "Unpaid"}
                            </Button>
                          ) : (
                            <StatusBadge status={s.status} />
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {completedPlans.length > 0 && (
        <section className="space-y-2.5 pt-2">
          <h2 className="text-xs font-medium text-muted-foreground">Completed ({completedPlans.length})</h2>
          <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card/75 shadow-xs">
            {completedPlans.map(({ plan, total, assigneeLabel }) => (
              <div key={plan.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{plan.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {assigneeLabel} · {plan.term_months}/{plan.term_months} paid
                  </p>
                </div>
                <span className="text-sm font-medium tabular-nums text-muted-foreground">{formatPeso(total)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <Drawer open={editingPlan !== null} onOpenChange={(open) => !open && setEditingPlan(null)}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>Edit installment</DrawerTitle>
              <DrawerDescription className="sr-only">
                Update the installment title, price, fee, payer, billing account, or split.
              </DrawerDescription>
            </DrawerHeader>
            {editingPlan && (
              <EditInstallmentForm
                key={editingPlan.id}
                plan={editingPlan}
                members={members}
                accounts={accounts}
                onClose={() => setEditingPlan(null)}
              />
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <AlertDialog open={confirmDeletePlan !== null} onOpenChange={(open) => !open && setConfirmDeletePlan(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete installment plan?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDeletePlan
                ? `This will permanently delete "${confirmDeletePlan.title}" and all ${confirmDeletePlan.term_months} monthly slices.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDeletePlan) handleDeletePlan(confirmDeletePlan);
                setConfirmDeletePlan(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete plan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
