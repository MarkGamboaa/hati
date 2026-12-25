"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check, Copy, CreditCard, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSettlement, recordSettlement } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { SettleSheet, type SettlePreset } from "@/components/settle-sheet";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { dateInCycle, formatCycle, formatShortDate, ordinal, todayISO } from "@/lib/cycle";
import { formatPeso, sumCentavos } from "@/lib/money";
import { computeLedger, pairStatus } from "@/lib/netting";
import { formatSummaryText } from "@/lib/summary";
import type { BillingAccount, Expense, Household, Member, Settlement, SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  cycle: string;
  household: Household;
  viewer: Member;
  members: Member[];
  accounts: BillingAccount[];
  expenses: Expense[];
  settlements: Settlement[];
};

type GroupFilter = "all" | "installment" | "recurring" | "one_off" | `account:${string}`;

export function HomeDashboard({ cycle, household, viewer, members, accounts, expenses, settlements }: Props) {
  const [group, setGroup] = useState<GroupFilter>("all");
  const [settlePreset, setSettlePreset] = useState<SettlePreset | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const [optSettlements, applySettlement] = useOptimistic(
    settlements,
    (state: Settlement[], action: { type: "add"; item: Settlement } | { type: "delete"; id: string }) => {
      if (action.type === "delete") return state.filter((s) => s.id !== action.id);
      return [action.item, ...state];
    },
  );

  const [optExpenses, applyExpense] = useOptimistic(
    expenses,
    (state: Expense[], action: { type: "markPaid"; ids: string[] }) => {
      const set = new Set(action.ids);
      return state.map((e) => (set.has(e.id) ? { ...e, status: "paid" } : e));
    },
  );

  const today = todayISO();
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  // Only show billing-account filter pills that actually appear in this user's visible expenses
  // (keeps personal credit cards of other members private and the bar clutter-free).
  const visibleAccountIds = useMemo(
    () => new Set(optExpenses.map((e) => e.billing_account_id).filter(Boolean)),
    [optExpenses],
  );
  const cycleAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          (a.cutoff_day !== null || a.due_day !== null || /spay|card|credit/i.test(a.name)) &&
          (visibleAccountIds.size === 0 || visibleAccountIds.has(a.id)),
      ),
    [accounts, visibleAccountIds],
  );
  const selectedAccount = useMemo(
    () => (group.startsWith("account:") ? accountMap.get(group.slice(8)) ?? null : null),
    [group, accountMap],
  );

  const filteredExpenses = useMemo(() => {
    if (group === "all") return optExpenses;
    if (group.startsWith("account:")) {
      const accountId = group.slice(8);
      return optExpenses.filter((e) => e.billing_account_id === accountId);
    }
    return optExpenses.filter((e) => e.category === group);
  }, [optExpenses, group]);

  // Settlements apply to the combined cycle balance; when viewing a single group, show gross group amounts.
  const activeSettlements = useMemo(() => (group === "all" ? optSettlements : []), [group, optSettlements]);

  const ledger = useMemo(
    () => computeLedger(filteredExpenses, activeSettlements, memberIds),
    [filteredExpenses, activeSettlements, memberIds],
  );

  // Separate what you need to pay vs. what you need to collect so balances with different people never blur together.
  const { toPay, toCollect } = useMemo(() => {
    let pay = 0;
    let collect = 0;
    for (const p of ledger.debts) {
      if (p.from === viewer.id) pay += p.amount;
      else if (p.to === viewer.id) collect += p.amount;
    }
    return { toPay: pay, toCollect: collect };
  }, [ledger.debts, viewer.id]);

  const myNet = toCollect - toPay;
  const totalSpend = useMemo(
    () => sumCentavos(filteredExpenses.filter((e) => e.status !== "draft").map((e) => e.total_centavos)),
    [filteredExpenses],
  );
  const spayTotal = useMemo(
    () => sumCentavos(filteredExpenses.filter((e) => e.category === "installment").map((e) => e.total_centavos)),
    [filteredExpenses],
  );

  // Group this cycle's installment totals per billing account so each SPayLater shows with its own due date.
  const accountDueRows = useMemo(() => {
    const totals = new Map<string, number>();
    for (const e of filteredExpenses) {
      if (e.category !== "installment") continue;
      const key = e.billing_account_id ?? "__none__";
      totals.set(key, (totals.get(key) ?? 0) + e.total_centavos);
    }
    return [...totals.entries()].map(([key, total]) => {
      const acct = key === "__none__" ? null : accountMap.get(key) ?? null;
      return {
        key,
        name: acct?.name ?? "Installments",
        dueISO: acct?.due_day ? dateInCycle(cycle, acct.due_day) : null,
        total,
      };
    });
  }, [filteredExpenses, accountMap, cycle]);

  const unpaidBills = useMemo(
    () => filteredExpenses.filter((e) => e.category !== "installment" && e.status !== "paid"),
    [filteredExpenses],
  );

  const filterTabs = useMemo(() => {
    const items: { id: GroupFilter; label: string }[] = [{ id: "all", label: "All" }];
    for (const a of cycleAccounts) {
      items.push({ id: `account:${a.id}`, label: a.name });
    }
    if (cycleAccounts.length !== 1) {
      items.push({ id: "installment", label: "All Installments" });
    }
    items.push({ id: "recurring", label: "Bills" }, { id: "one_off", label: "One-Off" });
    return items;
  }, [cycleAccounts]);

  const activeFilterLabel = filterTabs.find((t) => t.id === group)?.label ?? "All";

  const openSettle = (fromMemberId: string, toMemberId: string, amountCentavos: number) => {
    setSettlePreset({ fromMemberId, toMemberId, amountCentavos });
    setSettleOpen(true);
  };

  const copySummary = async (member: Member) => {
    const text = formatSummaryText(member, {
      cycle,
      members,
      expenses: filteredExpenses,
      settlements: activeSettlements,
      accounts,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(member.id);
      const tag = group === "all" ? "" : ` (${activeFilterLabel})`;
      toast.success(`Copied ${member.display_name}'s ${formatCycle(cycle)}${tag} summary`);
      setTimeout(() => setCopiedId((cur) => (cur === member.id ? null : cur)), 1800);
    } catch {
      toast.error("Couldn't copy to clipboard.");
    }
  };

  const handleDeleteSettlement = (id: string) => {
    startTransition(async () => {
      applySettlement({ type: "delete", id });
      const res = await deleteSettlement(id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Settlement removed");
    });
  };

  const handleOptimisticSettle = (payload: {
    from_member_id: string;
    to_member_id: string;
    amount_centavos: number;
    method: SettlementMethod;
    note?: string;
    expense_ids?: string[];
  }) => {
    const tempSettlement: Settlement = {
      id: `optimistic-${Date.now()}`,
      household_id: household.id,
      from_member_id: payload.from_member_id,
      to_member_id: payload.to_member_id,
      amount_centavos: payload.amount_centavos,
      cycle_month: cycle,
      method: payload.method,
      settled_at: new Date().toISOString(),
      note: payload.note ?? null,
      created_by_member_id: viewer.id,
    };

    // Determine which expenses will be settled by this payment so Upcoming due updates in 0ms too.
    const nextLedger = computeLedger(optExpenses, [tempSettlement, ...optSettlements], memberIds);
    const involved = new Set([payload.from_member_id, payload.to_member_id]);
    const selectedIds = new Set(payload.expense_ids ?? []);
    const autoPaidIds = optExpenses
      .filter((e) => {
        if (e.status === "draft" || e.status === "paid" || !involved.has(e.paid_by_member_id)) return false;
        const otherDebtors = e.expense_splits
          .filter((s) => s.member_id !== e.paid_by_member_id && s.owed_centavos > 0)
          .map((s) => s.member_id);
        if (otherDebtors.length === 0) return false;
        if (selectedIds.has(e.id) && otherDebtors.length === 1 && otherDebtors[0] === payload.from_member_id) {
          return true;
        }
        return otherDebtors.every(
          (debtorId) => !nextLedger.debts.some((d) => d.from === debtorId && d.to === e.paid_by_member_id && d.amount > 0),
        );
      })
      .map((e) => e.id);

    startTransition(async () => {
      applySettlement({ type: "add", item: tempSettlement });
      if (autoPaidIds.length > 0) {
        applyExpense({ type: "markPaid", ids: autoPaidIds });
      }
      const res = await recordSettlement({ ...payload, cycle_month: cycle });
      if (!res.ok) toast.error(res.error);
    });
  };

  // Show other members to view your private pairwise balance with each person.
  const otherMembers = members.filter((m) => m.id !== viewer.id);

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">{household.name}</h1>
          <p className="text-xs text-muted-foreground">Hi, {viewer.display_name}</p>
        </div>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Horizontal scrollable filter pills (no truncation, supports multiple SPayLater accounts) */}
      <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-0.5">
        {filterTabs.map((t) => {
          const active = group === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setGroup(t.id)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors",
                active
                  ? "border-foreground bg-foreground text-background shadow-2xs"
                  : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Primary Hero Card: Clear To Pay / To Collect breakdown */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="rounded-2xl border border-border bg-card p-5 shadow-2xs"
      >
        <div className="flex items-start justify-between gap-3">
          {toPay > 0 && toCollect > 0 ? (
            <div className="grid flex-1 grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground">To pay</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-negative">
                  {formatPeso(toPay)}
                </p>
              </div>
              <div className="border-l border-border pl-4">
                <p className="text-xs font-medium text-muted-foreground">To collect</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-positive">
                  {formatPeso(toCollect)}
                </p>
              </div>
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                {toCollect > 0 ? "To collect" : toPay > 0 ? "To pay" : "Your balance"}
              </p>
              <p
                className={cn(
                  "mt-1 text-4xl font-semibold tracking-tight tabular-nums",
                  toCollect > 0 ? "text-positive" : toPay > 0 ? "text-negative" : "text-foreground",
                )}
              >
                {toCollect > 0 ? formatPeso(toCollect) : toPay > 0 ? formatPeso(toPay) : "All settled"}
              </p>
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => copySummary(viewer)}
            className="shrink-0 rounded-full"
          >
            {copiedId === viewer.id ? <Check className="size-3.5 text-positive" /> : <Copy className="size-3.5" />}
            <span>Copy mine</span>
          </Button>
        </div>

        {toPay > 0 && toCollect > 0 && (
          <p className="mt-2.5 text-xs text-muted-foreground tabular-nums">
            Overall net: {myNet === 0 ? "₱0.00" : `${myNet > 0 ? "+" : "-"}${formatPeso(Math.abs(myNet))}`}
          </p>
        )}
        {group !== "all" && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Showing {activeFilterLabel} only (before settlements).
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4">
          <div>
            <p className="text-xs text-muted-foreground">
              {group === "all" ? "Your shared total" : `${activeFilterLabel} total`}
            </p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{formatPeso(totalSpend)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {selectedAccount
                ? `${selectedAccount.name}${selectedAccount.due_day ? ` · due ${ordinal(selectedAccount.due_day)}` : ""}`
                : "Installments total"}
            </p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{formatPeso(spayTotal)}</p>
          </div>
        </div>
      </motion.section>

      {/* Member Balance Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Your balances</h2>
          <span className="text-xs text-muted-foreground">{formatCycle(cycle)}</span>
        </div>

        {otherMembers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-5 text-center">
            <p className="text-sm text-muted-foreground">Invite your family members in Settings to start splitting.</p>
            <Button asChild variant="outline" size="sm" className="mt-3">
              <Link href="/settings">Open Settings</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {otherMembers.map((m) => {
              const pair = ledger.pairs.find(
                (p) => (p.from === viewer.id && p.to === m.id) || (p.from === m.id && p.to === viewer.id),
              );
              const viewerOwes = pair ? pair.from === viewer.id && pair.amount > 0 : false;
              const owesViewer = pair ? pair.to === viewer.id && pair.amount > 0 : false;
              // Only treat a pair as overdue when at least one unpaid expense between them actually has a due date.
              const pairDueISO =
                filteredExpenses
                  .filter(
                    (e) =>
                      e.status !== "draft" &&
                      e.status !== "paid" &&
                      e.due_date !== null &&
                      ((e.paid_by_member_id === viewer.id && e.expense_splits.some((s) => s.member_id === m.id && s.owed_centavos > 0)) ||
                        (e.paid_by_member_id === m.id && e.expense_splits.some((s) => s.member_id === viewer.id && s.owed_centavos > 0))),
                  )
                  .map((e) => e.due_date!)
                  .sort()[0] ?? null;
              const status = pair ? pairStatus(pair, pairDueISO, today) : null;

              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{m.display_name}</span>
                      {status && <StatusBadge status={status} />}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {owesViewer && pair ? (
                        <>
                          Owes you <span className="font-semibold tabular-nums text-positive">{formatPeso(pair.amount)}</span>
                        </>
                      ) : viewerOwes && pair ? (
                        <>
                          You owe <span className="font-semibold tabular-nums text-negative">{formatPeso(pair.amount)}</span>
                        </>
                      ) : pair && pair.settled > 0 ? (
                        <>Settled {formatPeso(pair.settled)}</>
                      ) : (
                        "Nothing due this month"
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => copySummary(m)}
                      aria-label={`Copy ${m.display_name}'s breakdown`}
                      title={`Copy ${m.display_name}'s breakdown`}
                    >
                      {copiedId === m.id ? <Check className="size-4 text-positive" /> : <Copy className="size-4" />}
                    </Button>
                    {pair && pair.amount > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openSettle(pair.from, pair.to, pair.amount)}
                      >
                        Settle
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upcoming Due Preview */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Upcoming due</h2>
          <Link href={`/bills?m=${cycle}`} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            All bills <ArrowRight className="size-3.5" />
          </Link>
        </div>

        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
          {accountDueRows.map((row) => (
            <Link
              key={row.key}
              href={`/installments?m=${cycle}`}
              className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <CreditCard className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.dueISO ? `Due ${formatShortDate(row.dueISO)}` : formatCycle(cycle)}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{formatPeso(row.total)}</span>
            </Link>
          ))}

          {unpaidBills.slice(0, 4).map((bill) => {
            const payer = memberMap.get(bill.paid_by_member_id)?.display_name ?? "Member";
            const isOverdue = bill.status !== "draft" && bill.due_date !== null && today > bill.due_date;
            return (
              <Link
                key={bill.id}
                href={`/bills?m=${cycle}`}
                className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-foreground">{bill.title}</p>
                    <StatusBadge status={isOverdue ? "overdue" : bill.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {bill.status === "draft"
                      ? "Tap Bills to enter amount"
                      : `Paid by ${payer}${bill.due_date ? ` · due ${formatShortDate(bill.due_date)}` : ""}`}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {bill.status === "draft" ? "—" : formatPeso(bill.total_centavos)}
                </span>
              </Link>
            );
          })}

          {spayTotal === 0 && unpaidBills.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-muted-foreground">
              No unpaid bills for {formatCycle(cycle)}. Tap <span className="font-medium text-foreground">+</span> to add one.
            </div>
          )}
        </div>
      </section>

      {/* Settlements logged this cycle */}
      {optSettlements.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Payments recorded</h2>
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
            {optSettlements.map((s) => {
              const from = memberMap.get(s.from_member_id)?.display_name ?? "Member";
              const to = memberMap.get(s.to_member_id)?.display_name ?? "Member";
              const canDelete =
                !s.id.startsWith("optimistic-") &&
                (viewer.role === "owner" || s.created_by_member_id === viewer.id);
              return (
                <div key={s.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {from} → {to}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {s.method}
                      {s.note ? ` · ${s.note}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums text-positive">{formatPeso(s.amount_centavos)}</span>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeleteSettlement(s.id)}
                        aria-label="Remove settlement"
                        className="text-muted-foreground hover:text-negative"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <SettleSheet
        open={settleOpen}
        onOpenChange={setSettleOpen}
        cycle={cycle}
        members={members}
        expenses={optExpenses}
        preset={settlePreset}
        onOptimisticSubmit={handleOptimisticSettle}
      />
    </div>
  );
}
