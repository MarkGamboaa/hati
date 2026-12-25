"use client";

import { useMemo, useOptimistic, useTransition } from "react";
import { Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteInstallmentPlan, setExpenseStatus } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { compareCycles, formatCycle, ordinal, todayISO } from "@/lib/cycle";
import { formatPeso, sumCentavos } from "@/lib/money";
import type { BillingAccount, Expense, InstallmentPlan, Member } from "@/lib/types";

type Props = {
  cycle: string;
  viewer: Member;
  members: Member[];
  accounts: BillingAccount[];
  plans: InstallmentPlan[];
  slices: Expense[];
};

export function InstallmentsView({ cycle, viewer, members, accounts, plans, slices }: Props) {
  const [pending, startTransition] = useTransition();
  const today = todayISO();

  const [optimisticSlices, setOptimisticSlices] = useOptimistic(
    slices,
    (state: Expense[], action: { type: "status"; id: string; status: "paid" | "unpaid" } | { type: "deletePlan"; planId: string }) => {
      if (action.type === "deletePlan") return state.filter((s) => s.installment_group_id !== action.planId);
      return state.map((s) => (s.id === action.id ? { ...s, status: action.status } : s));
    },
  );

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const spayAccount = useMemo(
    () => accounts.find((a) => /spay/i.test(a.name)) ?? accounts.find((a) => a.due_day !== null) ?? null,
    [accounts],
  );

  const thisMonthTotal = useMemo(
    () => sumCentavos(optimisticSlices.filter((s) => s.cycle_month === cycle).map((s) => s.total_centavos)),
    [optimisticSlices, cycle],
  );

  const remainingTotal = useMemo(
    () =>
      sumCentavos(
        optimisticSlices
          .filter((s) => s.status !== "paid" && compareCycles(s.cycle_month, cycle) >= 0)
          .map((s) => s.total_centavos),
      ),
    [optimisticSlices, cycle],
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
        const remaining = sumCentavos(planSlices.filter((s) => s.status !== "paid").map((s) => s.total_centavos));
        const total = plan.principal_centavos + plan.fee_centavos;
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
  }, [plans, optimisticSlices, cycle, memberMap]);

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

  const handleDeletePlan = (plan: InstallmentPlan) => {
    startTransition(async () => {
      setOptimisticSlices({ type: "deletePlan", planId: plan.id });
      const res = await deleteInstallmentPlan(plan.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Deleted ${plan.title}`);
    });
  };

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">Installments</h1>
          <p className="text-xs text-muted-foreground">
            {spayAccount?.due_day ? `${spayAccount.name} due on the ${ordinal(spayAccount.due_day)}` : "Monthly roll-offs"}
          </p>
        </div>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Summary bar */}
      <section className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <div>
          <p className="text-xs text-muted-foreground">Due in {formatCycle(cycle)}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{formatPeso(thisMonthTotal)}</p>
        </div>
        <div className="border-l border-border pl-3">
          <p className="text-xs text-muted-foreground">Total remaining</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{formatPeso(remainingTotal)}</p>
        </div>
      </section>

      {activePlans.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">No active installments</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Tap <span className="font-medium text-foreground">+</span> below to add an SPayLater or installment purchase.
          </p>
        </div>
      ) : (
        <section className="space-y-3">
          {activePlans.map(({ plan, slices: planSlices, paidCount, currentSlice, remaining, assigneeLabel }) => {
            const payer = memberMap.get(plan.paid_by_member_id)?.display_name ?? "Owner";
            const acct = plan.billing_account_id ? accountMap.get(plan.billing_account_id) : null;
            const pct = Math.round((paidCount / plan.term_months) * 100);
            const sliceAmount = (currentSlice ?? planSlices[planSlices.length - 1]).total_centavos;
            const sliceOverdue =
              currentSlice !== null &&
              currentSlice.status !== "paid" &&
              currentSlice.due_date !== null &&
              today > currentSlice.due_date;
            const canToggle =
              currentSlice !== null &&
              (viewer.role === "owner" ||
                currentSlice.created_by_member_id === viewer.id ||
                currentSlice.paid_by_member_id === viewer.id);
            const canDelete = viewer.role === "owner" || planSlices[0]?.created_by_member_id === viewer.id;

            return (
              <div key={plan.id} className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-foreground">{plan.title}</h2>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {assigneeLabel}
                      </span>
                      {currentSlice && <StatusBadge status={sliceOverdue ? "overdue" : currentSlice.status} />}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {acct ? `${acct.name} · ` : ""}
                      Paid by {payer} · Starts {formatCycle(plan.first_cycle_month)}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-base font-semibold tabular-nums text-foreground">{formatPeso(sliceAmount)}</p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">per month</p>
                  </div>
                </div>

                <div className="mt-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium tabular-nums text-foreground">
                      {paidCount} of {plan.term_months} paid
                    </span>
                    <span className="tabular-nums text-muted-foreground">{formatPeso(remaining)} left</span>
                  </div>
                  <Progress value={pct} className="h-1.5" />
                </div>

                <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-border pt-3">
                  <span className="text-xs text-muted-foreground">
                    {currentSlice
                      ? `Slice ${currentSlice.installment_no}/${currentSlice.installment_total} in ${formatCycle(cycle)}`
                      : `Not billed in ${formatCycle(cycle)}`}
                  </span>
                  <div className="flex items-center gap-1">
                    {currentSlice && canToggle && (
                      <Button
                        type="button"
                        variant={currentSlice.status === "paid" ? "secondary" : "outline"}
                        size="xs"
                        disabled={pending}
                        onClick={() => toggleSlice(currentSlice)}
                        className="h-8 px-2.5"
                      >
                        <Check className="size-3.5" />
                        <span>{currentSlice.status === "paid" ? "Paid" : "Mark paid"}</span>
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={pending}
                        onClick={() => handleDeletePlan(plan)}
                        aria-label={`Delete ${plan.title}`}
                        className="h-8 w-8 text-muted-foreground hover:text-negative"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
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
    </div>
  );
}
