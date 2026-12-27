"use client";

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { ArrowRight, Check, ChevronDown, Copy, CreditCard, Eye, EyeOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSettlement, recordSettlement } from "@/app/actions";
import { MemberAvatar } from "@/components/member-avatar";
import { MonthSwitcher } from "@/components/month-switcher";
import { NavLink } from "@/components/nav-progress";
import { SettleSheet, type SettlePreset } from "@/components/settle-sheet";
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
  const [masked, setMasked] = useState(false);
  const [settlePreset, setSettlePreset] = useState<SettlePreset | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteSettlement, setConfirmDeleteSettlement] = useState<Settlement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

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

  const activeSettlements = useMemo(() => (group === "all" ? optSettlements : []), [group, optSettlements]);

  const ledger = useMemo(
    () => computeLedger(filteredExpenses, activeSettlements, memberIds),
    [filteredExpenses, activeSettlements, memberIds],
  );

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

  const accountDueRows = useMemo(() => {
    const totals = new Map<string, number>();
    for (const e of filteredExpenses) {
      if (e.category !== "installment" || e.status === "paid" || e.status === "draft") continue;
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
    for (const a of cycleAccounts) items.push({ id: `account:${a.id}`, label: a.name });
    if (cycleAccounts.length !== 1) items.push({ id: "installment", label: "Installments" });
    items.push({ id: "recurring", label: "Bills" }, { id: "one_off", label: "One-Off" });
    return items;
  }, [cycleAccounts]);

  const activeFilterLabel = filterTabs.find((t) => t.id === group)?.label ?? "All";
  const money = (centavos: number) => (masked ? "₱••••" : formatPeso(centavos));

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
      toast.success(`Copied ${member.display_name}'s summary`);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedId((cur) => (cur === member.id ? null : cur));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      toast.error("Couldn't copy to clipboard.");
    }
  };

  const handleDeleteSettlement = (id: string) => {
    startTransition(async () => {
      applySettlement({ type: "delete", id });
      const res = await deleteSettlement(id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Payment removed");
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
        if (selectedIds.has(e.id) && otherDebtors.length === 1 && otherDebtors[0] === payload.from_member_id) return true;
        return otherDebtors.every(
          (debtorId) => !nextLedger.debts.some((d) => d.from === debtorId && d.to === e.paid_by_member_id && d.amount > 0),
        );
      })
      .map((e) => e.id);

    startTransition(async () => {
      applySettlement({ type: "add", item: tempSettlement });
      if (autoPaidIds.length > 0) applyExpense({ type: "markPaid", ids: autoPaidIds });
      const res = await recordSettlement({ ...payload, cycle_month: cycle });
      if (!res.ok) toast.error(res.error);
    });
  };

  const otherMembers = useMemo(() => members.filter((m) => m.id !== viewer.id), [members, viewer.id]);

  const pairDueByMember = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const m of otherMembers) {
      let earliest: string | null = null;
      for (const e of filteredExpenses) {
        if (e.status === "draft" || e.status === "paid" || !e.due_date) continue;
        const involvesPair =
          (e.paid_by_member_id === viewer.id && e.expense_splits.some((s) => s.member_id === m.id && s.owed_centavos > 0)) ||
          (e.paid_by_member_id === m.id && e.expense_splits.some((s) => s.member_id === viewer.id && s.owed_centavos > 0));
        if (involvesPair && (!earliest || e.due_date < earliest)) {
          earliest = e.due_date;
        }
      }
      map.set(m.id, earliest);
    }
    return map;
  }, [otherMembers, filteredExpenses, viewer.id]);

  const breakdownFor = (memberId: string) => {
    type Item = {
      id: string;
      title: string;
      meta: string | null;
      amount: number; // positive = they owe you, negative = you owe them
      paid: boolean;
    };
    const groups = new Map<string, { label: string; items: Item[]; subtotal: number }>();
    const addItem = (key: string, label: string, item: Item) => {
      const existing = groups.get(key) ?? { label, items: [], subtotal: 0 };
      existing.items.push(item);
      existing.subtotal += item.amount;
      groups.set(key, existing);
    };

    for (const e of filteredExpenses) {
      if (e.status === "draft") continue;
      let signed = 0;
      if (e.paid_by_member_id === viewer.id) {
        const s = e.expense_splits.find((sp) => sp.member_id === memberId);
        if (s && s.owed_centavos > 0) signed = s.owed_centavos;
      } else if (e.paid_by_member_id === memberId) {
        const s = e.expense_splits.find((sp) => sp.member_id === viewer.id);
        if (s && s.owed_centavos > 0) signed = -s.owed_centavos;
      }
      if (signed === 0) continue;

      let key: string;
      let label: string;
      if (e.category === "installment") {
        const acct = e.billing_account_id ? accountMap.get(e.billing_account_id) : null;
        key = acct ? `acct:${acct.id}` : "installment";
        label = acct ? acct.name : "Installments";
      } else if (e.category === "recurring") {
        key = "recurring";
        label = "Bills";
      } else {
        key = "one_off";
        label = "One-Off";
      }

      const meta =
        e.category === "installment" && e.installment_no && e.installment_total
          ? `${e.installment_no}/${e.installment_total}`
          : e.due_date
            ? formatShortDate(e.due_date)
            : null;

      addItem(key, label, {
        id: e.id,
        title: e.title,
        meta,
        amount: signed,
        paid: e.status === "paid",
      });
    }

    const payments = activeSettlements
      .filter(
        (s) =>
          (s.from_member_id === memberId && s.to_member_id === viewer.id) ||
          (s.from_member_id === viewer.id && s.to_member_id === memberId),
      )
      .map((s) => ({
        id: s.id,
        title: s.note ? `${s.method} · ${s.note}` : s.method,
        meta: s.settled_at ? formatShortDate(s.settled_at) : "",
        // Payment from them -> reduces what they owe you (negative), payment from you -> positive
        amount: s.from_member_id === memberId ? -s.amount_centavos : s.amount_centavos,
      }));

    return { groups: [...groups.values()], payments };
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{household.name}</h1>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Filter pills */}
      <div
        role="group"
        aria-label="Filter expenses"
        className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
      >
        {filterTabs.map((t) => {
          const active = group === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              onClick={() => setGroup(t.id)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Unboxed Hero Balance (Wise / Mercury ledger header) */}
      <section className="border-b border-border pb-6">
        <div className="flex items-start justify-between gap-4">
          {toPay > 0 && toCollect > 0 ? (
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">To pay</span>
                  <button
                    type="button"
                    aria-pressed={masked}
                    onClick={() => setMasked((m) => !m)}
                    aria-label={masked ? "Show amounts" : "Hide amounts"}
                    className="-m-1.5 rounded-md p-1.5 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {masked ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                  </button>
                </div>
                <p className="mt-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums text-negative md:text-4xl">
                  {money(toPay)}
                </p>
              </div>
              <div>
                <span className="text-xs font-medium text-muted-foreground">To collect</span>
                <p className="mt-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums text-positive md:text-4xl">
                  {money(toCollect)}
                </p>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  {toCollect > 0 ? "To collect" : toPay > 0 ? "To pay" : "Balance"}
                </span>
                <button
                  type="button"
                  aria-pressed={masked}
                  onClick={() => setMasked((m) => !m)}
                  aria-label={masked ? "Show amounts" : "Hide amounts"}
                  className="-m-1.5 rounded-md p-1.5 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {masked ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                </button>
              </div>
              <p
                className={cn(
                  "mt-1 text-4xl font-semibold tracking-[-0.03em] tabular-nums md:text-5xl",
                  toCollect > 0 ? "text-positive" : toPay > 0 ? "text-negative" : "text-foreground",
                )}
              >
                {toCollect > 0 ? money(toCollect) : toPay > 0 ? money(toPay) : "All settled"}
              </p>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => copySummary(viewer)}
            className="h-9 shrink-0 rounded-full"
          >
            {copiedId === viewer.id ? <Check className="size-3.5 text-positive" /> : <Copy className="size-3.5" />}
            <span>Copy</span>
          </Button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs text-muted-foreground">
          {selectedAccount ? (
            <span>
              {selectedAccount.name}
              {selectedAccount.due_day ? ` · Due ${ordinal(selectedAccount.due_day)}` : ""}{" "}
              <strong className="font-semibold tabular-nums text-foreground">{money(totalSpend)}</strong>
            </span>
          ) : (
            <>
              <span>
                {group === "all" ? "Total" : activeFilterLabel}{" "}
                <strong className="font-semibold tabular-nums text-foreground">{money(totalSpend)}</strong>
              </span>
              {group === "all" && (
                <span>
                  Installments <strong className="font-semibold tabular-nums text-foreground">{money(spayTotal)}</strong>
                </span>
              )}
            </>
          )}
          {toPay > 0 && toCollect > 0 && (
            <span>
              Net{" "}
              <strong className="font-semibold tabular-nums text-foreground">
                {masked ? "₱••••" : `${myNet >= 0 ? "+" : "-"}${formatPeso(Math.abs(myNet))}`}
              </strong>
            </span>
          )}
        </div>
      </section>

      <div className="space-y-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8 lg:space-y-0">
        {/* Left column: Balances ledger */}
        <section className="space-y-2.5 lg:col-span-7">
          <h2 className="text-xs font-medium text-muted-foreground">People</h2>

          {otherMembers.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border px-5 py-8 text-center">
              <p className="text-xs text-muted-foreground">Add your household members to start splitting bills and tracking balances.</p>
              <Button asChild variant="outline" size="sm">
                <NavLink href="/settings">Invite members</NavLink>
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {otherMembers.map((m) => {
                const pair = ledger.pairs.find(
                  (p) => (p.from === viewer.id && p.to === m.id) || (p.from === m.id && p.to === viewer.id),
                );
                const viewerOwes = pair ? pair.from === viewer.id && pair.amount > 0 : false;
                const owesViewer = pair ? pair.to === viewer.id && pair.amount > 0 : false;
                const pairDueISO = pairDueByMember.get(m.id) ?? null;
                const status = pair ? pairStatus(pair, pairDueISO, today) : null;
                const expanded = expandedMemberId === m.id;
                const detail = expanded ? breakdownFor(m.id) : null;

                return (
                  <div key={m.id}>
                    <div className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30">
                      <button
                        type="button"
                        onClick={() => setExpandedMemberId(expanded ? null : m.id)}
                        aria-expanded={expanded}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <MemberAvatar name={m.display_name} src={m.avatar_url} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-foreground">{m.display_name}</span>
                            {status && <StatusBadge status={status} />}
                            <ChevronDown
                              className={cn(
                                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                                expanded && "rotate-180",
                              )}
                            />
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {owesViewer && pair ? (
                              <>
                                Owes you <span className="font-medium tabular-nums text-positive">{money(pair.amount)}</span>
                              </>
                            ) : viewerOwes && pair ? (
                              <>
                                You owe <span className="font-medium tabular-nums text-negative">{money(pair.amount)}</span>
                              </>
                            ) : pair && pair.settled > 0 ? (
                              <>Settled {money(pair.settled)}</>
                            ) : (
                              "Settled"
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => copySummary(m)}
                          aria-label={`Copy ${m.display_name}'s breakdown`}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          {copiedId === m.id ? <Check className="size-4 text-positive" /> : <Copy className="size-4" />}
                        </Button>
                        {pair && pair.amount > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 rounded-lg px-3 text-xs"
                            onClick={() => openSettle(pair.from, pair.to, pair.amount)}
                          >
                            Settle
                          </Button>
                        )}
                      </div>
                    </div>

                    {expanded && detail && (
                      <div className="border-t border-border/60 bg-muted/20 px-4 py-3 text-xs">
                        {detail.groups.length === 0 && detail.payments.length === 0 ? (
                          <p className="text-muted-foreground">No items in this month.</p>
                        ) : (
                          <div className="space-y-3">
                            {detail.groups.map((g) => (
                              <div key={g.label} className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                                  <span>{g.label}</span>
                                  <span className="tabular-nums text-foreground/80">
                                    {masked ? "₱••••" : `${g.subtotal < 0 ? "-" : ""}${formatPeso(Math.abs(g.subtotal))}`}
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  {g.items.map((item) => (
                                    <div key={item.id} className="flex items-center justify-between gap-3 py-0.5">
                                      <div className="flex min-w-0 items-center gap-1.5">
                                        <span className="truncate text-foreground">{item.title}</span>
                                        {item.meta && (
                                          <span className="shrink-0 text-[11px] text-muted-foreground">{item.meta}</span>
                                        )}
                                        {item.paid && (
                                          <span className="shrink-0 rounded-full bg-positive-subtle px-1.5 py-0.5 text-[10px] font-medium text-positive">
                                            Paid
                                          </span>
                                        )}
                                      </div>
                                      <span
                                        className={cn(
                                          "shrink-0 font-medium tabular-nums",
                                          item.amount > 0 ? "text-positive" : "text-negative",
                                        )}
                                      >
                                        {masked
                                          ? "₱••••"
                                          : `${item.amount > 0 ? "+" : "-"}${formatPeso(Math.abs(item.amount))}`}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}

                            {detail.payments.length > 0 && (
                              <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                                <div className="text-[11px] font-medium text-muted-foreground">Payments</div>
                                <div className="space-y-1">
                                  {detail.payments.map((p) => (
                                    <div key={p.id} className="flex items-center justify-between gap-3 py-0.5">
                                      <span className="truncate text-muted-foreground">
                                        {p.title} · {p.meta}
                                      </span>
                                      <span className="shrink-0 font-medium tabular-nums text-muted-foreground">
                                        {masked ? "₱••••" : `${p.amount > 0 ? "+" : "-"}${formatPeso(Math.abs(p.amount))}`}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right column: Upcoming due + Payments */}
        <div className="space-y-6 lg:col-span-5">
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-muted-foreground">Due</h2>
              <NavLink href={`/bills?m=${cycle}`} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                Bills <ArrowRight className="size-3" />
              </NavLink>
            </div>

            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {accountDueRows.map((row) => (
                <NavLink
                  key={row.key}
                  href={`/installments?m=${cycle}`}
                  className="flex min-h-13 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                      <CreditCard className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.dueISO ? formatShortDate(row.dueISO) : formatCycle(cycle)}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">{money(row.total)}</span>
                </NavLink>
              ))}

              {unpaidBills.slice(0, 5).map((bill) => {
                const payer = memberMap.get(bill.paid_by_member_id)?.display_name ?? "Member";
                const isOverdue = bill.status !== "draft" && bill.due_date !== null && today > bill.due_date;
                return (
                  <NavLink
                    key={bill.id}
                    href={`/bills?m=${cycle}`}
                    className="flex min-h-13 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">{bill.title}</p>
                        <StatusBadge status={isOverdue ? "overdue" : bill.status} />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {payer}
                        {bill.due_date ? ` · ${formatShortDate(bill.due_date)}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                      {bill.status === "draft" ? "—" : money(bill.total_centavos)}
                    </span>
                  </NavLink>
                );
              })}

              {accountDueRows.length === 0 && unpaidBills.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-muted-foreground">Nothing due</div>
              )}
            </div>
          </section>

          {optSettlements.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-medium text-muted-foreground">Payments</h2>
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {optSettlements.map((s) => {
                  const from = memberMap.get(s.from_member_id)?.display_name ?? "Member";
                  const to = memberMap.get(s.to_member_id)?.display_name ?? "Member";
                  const canDelete =
                    !s.id.startsWith("optimistic-") &&
                    (s.from_member_id === viewer.id ||
                      s.to_member_id === viewer.id ||
                      s.created_by_member_id === viewer.id);
                  return (
                    <div key={s.id} className="flex min-h-13 items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {from} → {to}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {s.method}
                          {s.note ? ` · ${s.note}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-sm font-medium tabular-nums text-positive">{money(s.amount_centavos)}</span>
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setConfirmDeleteSettlement(s)}
                            aria-label={`Remove ${formatPeso(s.amount_centavos)} payment`}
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
          )}
        </div>
      </div>

      <SettleSheet
        open={settleOpen}
        onOpenChange={setSettleOpen}
        cycle={cycle}
        members={members}
        accounts={accounts}
        expenses={optExpenses}
        preset={settlePreset}
        onOptimisticSubmit={handleOptimisticSettle}
      />

      <AlertDialog
        open={confirmDeleteSettlement !== null}
        onOpenChange={(open) => !open && setConfirmDeleteSettlement(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove recorded payment?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDeleteSettlement
                ? `This will remove the ${formatPeso(confirmDeleteSettlement.amount_centavos)} ${confirmDeleteSettlement.method} payment and recalculate balances for ${formatCycle(cycle)}.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDeleteSettlement) handleDeleteSettlement(confirmDeleteSettlement.id);
                setConfirmDeleteSettlement(null);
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
