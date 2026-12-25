"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { Check, ChevronDown, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteInstallmentPlan, setExpenseStatus, setInstallmentPaidCount, updateInstallmentPlan } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { SplitEditor } from "@/components/split-editor";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { compareCycles, dateInCycle, formatCycle, formatShortDate, ordinal, todayISO } from "@/lib/cycle";
import { centavosToInput, formatPeso, parsePeso, sliceInstallments, sumCentavos } from "@/lib/money";
import type { BillingAccount, Expense, InstallmentPlan, Member, SplitRule } from "@/lib/types";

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
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
            <Input
              id="edit-inst-price"
              type="text"
              inputMode="decimal"
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
              className="h-11 pl-7 font-semibold tabular-nums"
              required
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-inst-fee">Interest / fee</Label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
            <Input
              id="edit-inst-fee"
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="0.00"
              className="h-11 pl-7 tabular-nums"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-inst-payer">Paid by</Label>
          <select
            id="edit-inst-payer"
            value={payerId}
            onChange={(e) => setPayerId(e.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </div>
        {accounts.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="edit-inst-account">Billing account</Label>
            <select
              id="edit-inst-account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.due_day ? ` (due ${ordinal(a.due_day)})` : ""}
                </option>
              ))}
            </select>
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<InstallmentPlan | null>(null);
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

  // Payer sees the full SPayLater bill they owe; split participants see their own share.
  const amountForViewer = useMemo(
    () => (s: Expense) =>
      s.paid_by_member_id === viewer.id
        ? s.total_centavos
        : (s.expense_splits.find((sp) => sp.member_id === viewer.id)?.owed_centavos ?? 0),
    [viewer.id],
  );

  const thisMonthTotal = useMemo(
    () => sumCentavos(optimisticSlices.filter((s) => s.cycle_month === cycle).map(amountForViewer)),
    [optimisticSlices, cycle, amountForViewer],
  );

  const remainingTotal = useMemo(
    () =>
      sumCentavos(
        optimisticSlices
          .filter((s) => s.status !== "paid" && compareCycles(s.cycle_month, cycle) >= 0)
          .map(amountForViewer),
      ),
    [optimisticSlices, cycle, amountForViewer],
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
  }, [plans, optimisticSlices, cycle, memberMap, amountForViewer]);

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
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Installments</h1>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Unboxed summary bar */}
      <section className="flex flex-wrap items-baseline gap-x-10 gap-y-3 border-b border-border pb-6">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{formatCycle(cycle)}</p>
          <p className="mt-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums text-foreground md:text-4xl">
            {formatPeso(thisMonthTotal)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground">Remaining</p>
          <p className="mt-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums text-muted-foreground md:text-4xl">
            {formatPeso(remainingTotal)}
          </p>
        </div>
      </section>

      {activePlans.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center text-xs text-muted-foreground">
          No active installments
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
              <div key={plan.id} className="rounded-xl border border-border bg-card p-4">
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
                          aria-label="Decrease paid months"
                          className="inline-flex size-6 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
                        >
                          <Minus className="size-3" />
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
                          aria-label="Increase paid months"
                          className="inline-flex size-6 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
                        >
                          <Plus className="size-3" />
                        </button>
                      )}
                    </div>
                    <span className="tabular-nums text-muted-foreground">{formatPeso(remaining)} left</span>
                  </div>
                  <Progress value={pct} className="h-1.5" />
                </div>

                {/* Row 5: Quiet schedule toggle & payer actions */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : plan.id)}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>
                      {currentSlice
                        ? `${formatCycle(cycle)} (${currentSlice.installment_no}/${currentSlice.installment_total})`
                        : "Schedule"}
                    </span>
                    <ChevronDown className={`size-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                  </button>
                  <div className="flex items-center gap-1">
                    {currentSlice && canToggle && (
                      <Button
                        type="button"
                        variant={currentSlice.status === "paid" ? "secondary" : "outline"}
                        size="xs"
                        onClick={() => toggleSlice(currentSlice)}
                        className="h-8 px-2.5"
                      >
                        <Check className="size-3.5" />
                        <span>{currentSlice.status === "paid" ? "Paid" : "Mark paid"}</span>
                      </Button>
                    )}
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditingPlan(plan)}
                        aria-label={`Edit ${plan.title}`}
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeletePlan(plan)}
                        aria-label={`Delete ${plan.title}`}
                        className="h-8 w-8 text-muted-foreground hover:text-negative"
                      >
                        <Trash2 className="size-3.5" />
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
                              className="h-7 px-2 text-[11px]"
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
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/70">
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
    </div>
  );
}
