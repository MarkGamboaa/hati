"use client";

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { ArrowRight, Check, ChevronDown, Copy, CreditCard, Eye, EyeOff, HandCoins, Layers, ReceiptText, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { deleteSettlement, recordSettlement } from "@/app/actions";
import { MemberAvatar } from "@/components/member-avatar";
import { PaymentMethodBadge } from "@/components/method-picker";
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
import { shareLabel } from "@/lib/split";
import { formatSummaryText } from "@/lib/summary";
import { isAllowanceExpense, type BillingAccount, type Expense, type Household, type Member, type Settlement, type SettlementMethod } from "@/lib/types";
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

type GroupFilter = "all" | "installment" | "recurring" | "allowance" | "one_off" | `account:${string}`;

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
    if (group === "allowance") {
      return optExpenses.filter(isAllowanceExpense);
    }
    if (group === "recurring") {
      return optExpenses.filter((e) => e.category === "recurring" && !isAllowanceExpense(e));
    }
    return optExpenses.filter((e) => e.category === group);
  }, [optExpenses, group]);

  const activeSettlements = useMemo(() => (group === "all" ? optSettlements : []), [group, optSettlements]);

  const allLedger = useMemo(
    () => computeLedger(optExpenses, optSettlements, memberIds),
    [optExpenses, optSettlements, memberIds],
  );

  const ledger = useMemo(() => {
    if (group === "all") return allLedger;

    const rawLedger = computeLedger(filteredExpenses, [], memberIds);
    const unpaidLedger = computeLedger(
      filteredExpenses.filter((e) => e.status !== "paid"),
      [],
      memberIds,
    );

    const findPair = (pairs: typeof rawLedger.pairs, a: string, b: string) =>
      pairs.find((p) => (p.from === a && p.to === b) || (p.from === b && p.to === a));

    const pairs = rawLedger.pairs.map((p) => {
      const overall = findPair(allLedger.pairs, p.from, p.to);
      if (!overall || overall.amount <= 0) {
        return { ...p, amount: 0, settled: p.gross };
      }

      const unpaid = findPair(unpaidLedger.pairs, p.from, p.to);
      const unpaidInDir =
        !unpaid || unpaid.amount <= 0
          ? 0
          : unpaid.from === p.from
            ? unpaid.amount
            : 0;
      const overallInDir = overall.from === p.from ? overall.amount : 0;
      const remaining = Math.min(unpaidInDir, overallInDir);
      return {
        ...p,
        amount: remaining,
        settled: Math.max(0, p.gross - remaining),
      };
    });

    const net: Record<string, number> = Object.fromEntries(memberIds.map((id) => [id, 0]));
    for (const p of pairs) {
      net[p.from] = (net[p.from] ?? 0) - p.amount;
      net[p.to] = (net[p.to] ?? 0) + p.amount;
    }

    return { net, pairs, debts: pairs.filter((p) => p.amount > 0) };
  }, [group, allLedger, filteredExpenses, memberIds]);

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
    () =>
      sumCentavos(
        filteredExpenses
          .filter((e) => e.status !== "draft" && !isAllowanceExpense(e))
          .map((e) => e.total_centavos),
      ),
    [filteredExpenses],
  );
  const allowanceTotal = useMemo(
    () =>
      sumCentavos(
        filteredExpenses
          .filter((e) => e.status !== "draft" && isAllowanceExpense(e))
          .map((e) => e.total_centavos),
      ),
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

  const hasAllowance = useMemo(() => optExpenses.some(isAllowanceExpense), [optExpenses]);

  const filterTabs = useMemo(() => {
    const items: { id: GroupFilter; label: string }[] = [{ id: "all", label: "All" }];
    for (const a of cycleAccounts) items.push({ id: `account:${a.id}`, label: a.name });
    if (cycleAccounts.length !== 1) items.push({ id: "installment", label: "Installments" });
    items.push({ id: "recurring", label: "Bills" });
    if (hasAllowance) items.push({ id: "allowance", label: "Allowance" });
    items.push({ id: "one_off", label: "One-Off" });
    return items;
  }, [cycleAccounts, hasAllowance]);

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
      splitTag: string;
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
      } else if (isAllowanceExpense(e)) {
        key = "allowance";
        label = "Allowance";
      } else if (e.category === "recurring") {
        key = "recurring";
        label = "Bills";
      } else {
        key = "one_off";
        label = "One-Off";
      }

      const share = Math.abs(signed);
      const nonZero = e.expense_splits.filter((sp) => sp.owed_centavos > 0);
      let splitTag: string;
      if (nonZero.length <= 1 || share >= e.total_centavos) {
        splitTag = "Full";
      } else {
        const amounts = nonZero.map((sp) => sp.owed_centavos);
        const isEven = Math.max(...amounts) - Math.min(...amounts) <= 1;
        if (isEven && nonZero.length === 2) splitTag = "50/50";
        else if (isEven) splitTag = `${nonZero.length}-way`;
        else splitTag = shareLabel(share, e.total_centavos);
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
        splitTag,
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
        method: s.method,
        title: s.note ? `${s.method} · ${s.note}` : s.method,
        meta: s.settled_at ? formatShortDate(s.settled_at) : "",
        // Payment from them -> reduces what they owe you (negative), payment from you -> positive
        amount: s.from_member_id === memberId ? -s.amount_centavos : s.amount_centavos,
      }));

    const splitRank = (tag: string) => {
      if (tag === "Full") return 0;
      if (tag === "50/50") return 1;
      if (tag.endsWith("-way")) return 2;
      return 3;
    };

    const grouped = [...groups.values()].map((g) => {
      const buckets = new Map<string, { tag: string; items: Item[]; subtotal: number }>();
      for (const item of g.items) {
        const b = buckets.get(item.splitTag) ?? { tag: item.splitTag, items: [], subtotal: 0 };
        b.items.push(item);
        b.subtotal += item.amount;
        buckets.set(item.splitTag, b);
      }
      const subgroups = [...buckets.values()].sort(
        (a, b) => splitRank(a.tag) - splitRank(b.tag) || a.tag.localeCompare(b.tag),
      );
      return { ...g, subgroups };
    });

    return { groups: grouped, payments };
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display truncate text-2xl font-extrabold tracking-tight text-foreground">{household.name}</h1>
        </div>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Filter pills */}
      <div
        role="group"
        aria-label="Filter expenses"
        className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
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
                "inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-foreground text-background shadow-sm"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Colorful Bento Hero Grid */}
      <section className="grid gap-3 lg:grid-cols-12">
        <div
          className={cn(
            "flex flex-col justify-between rounded-3xl p-6 text-white lg:col-span-8",
            toPay === 0 ? "hati-hero-settled" : "hati-hero-coral",
          )}
        >
          <div className="relative z-10 flex items-start justify-between gap-4">
            {toPay > 0 && toCollect > 0 ? (
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      <span className="size-1.5 rounded-full bg-amber-200" aria-hidden="true" />
                      To pay
                    </span>
                    <button
                      type="button"
                      aria-pressed={masked}
                      onClick={() => setMasked((m) => !m)}
                      aria-label={masked ? "Show amounts" : "Hide amounts"}
                      className="rounded-full p-1.5 text-white/80 transition-colors outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80"
                    >
                      {masked ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                    </button>
                  </div>
                  <p className="font-display mt-2 text-3xl font-extrabold tracking-[-0.03em] tabular-nums text-white md:text-4xl">
                    {money(toPay)}
                  </p>
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    <span className="size-1.5 rounded-full bg-emerald-300" aria-hidden="true" />
                    To collect
                  </span>
                  <p className="font-display mt-2 text-3xl font-extrabold tracking-[-0.03em] tabular-nums text-emerald-100 md:text-4xl">
                    {money(toCollect)}
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 rounded-full",
                        toCollect > 0 ? "bg-emerald-300" : toPay > 0 ? "bg-amber-200" : "bg-lime-300",
                      )}
                    />
                    {toCollect > 0 ? "To collect" : toPay > 0 ? "To pay" : "All settled"}
                  </span>
                  <button
                    type="button"
                    aria-pressed={masked}
                    onClick={() => setMasked((m) => !m)}
                    aria-label={masked ? "Show amounts" : "Hide amounts"}
                    className="rounded-full p-1.5 text-white/80 transition-colors outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    {masked ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                  </button>
                </div>
                <p className="font-display mt-2.5 text-4xl font-extrabold tracking-[-0.03em] tabular-nums text-white md:text-5xl">
                  {toCollect > 0 ? money(toCollect) : toPay > 0 ? money(toPay) : "₱0.00"}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => copySummary(viewer)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3.5 text-xs font-semibold text-white backdrop-blur-sm transition-all outline-none hover:bg-white/25 active:scale-95 focus-visible:ring-2 focus-visible:ring-white/80"
            >
              {copiedId === viewer.id ? (
                <Check className="size-3.5 text-lime-200" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
              <span>{copiedId === viewer.id ? "Copied" : "Copy"}</span>
            </button>
          </div>

          {toPay > 0 && toCollect > 0 && (
            <div className="relative z-10 mt-5 border-t border-white/15 pt-3.5 text-xs text-white/85">
              Net balance{" "}
              <strong className="font-semibold tabular-nums text-white">
                {masked ? "₱••••" : `${myNet >= 0 ? "+" : "-"}${formatPeso(Math.abs(myNet))}`}
              </strong>
            </div>
          )}
        </div>

        {/* Calm, Harmonized Bento KPI Side Tiles */}
        <div className="grid grid-cols-2 gap-3 lg:col-span-4 lg:grid-cols-1">
          <div className="flex flex-col justify-between rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {selectedAccount
                  ? selectedAccount.name
                  : group === "all"
                    ? "Total spend"
                    : group === "allowance"
                      ? "Allowance"
                      : activeFilterLabel}
              </span>
              <span
                className={cn(
                  "flex size-8 items-center justify-center rounded-2xl",
                  group === "allowance"
                    ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                    : "bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300",
                )}
              >
                {group === "allowance" ? (
                  <HandCoins className="size-4" aria-hidden="true" />
                ) : (
                  <Wallet className="size-4" aria-hidden="true" />
                )}
              </span>
            </div>
            <div className="mt-3">
              <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {money(group === "allowance" ? allowanceTotal : totalSpend)}
              </p>
              {selectedAccount?.due_day ? (
                <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                  Due {ordinal(selectedAccount.due_day)}
                </p>
              ) : group !== "allowance" && allowanceTotal > 0 ? (
                <p className="mt-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                  Allowance · <span className="text-positive">{money(allowanceTotal)}</span>
                </p>
              ) : null}
            </div>
          </div>

          <NavLink
            href={`/installments?m=${cycle}`}
            className="group flex flex-col justify-between rounded-3xl border border-border/80 bg-card p-4 shadow-xs transition-colors hover:border-foreground/20"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Installments</span>
              <span className="flex size-8 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-700 transition-transform group-hover:scale-105 dark:bg-violet-400/15 dark:text-violet-300">
                <Layers className="size-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {money(spayTotal)}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                {formatCycle(cycle)} plans
              </p>
            </div>
          </NavLink>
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
            <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card shadow-xs">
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
                        {pair && pair.amount > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-9 rounded-full bg-primary/12 px-3.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                            onClick={() => openSettle(pair.from, pair.to, pair.amount)}
                          >
                            Settle
                          </Button>
                        )}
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
                      </div>
                    </div>

                    {expanded && detail && (
                      <div className="border-t border-border/60 bg-muted/20 px-4 py-3 text-xs">
                        {detail.groups.length === 0 && detail.payments.length === 0 ? (
                          <p className="text-muted-foreground">No items in this month.</p>
                        ) : (
                          <div className="space-y-3">
                            {detail.groups.map((g) => (
                              <div key={g.label} className="space-y-2">
                                <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                                  <span>
                                    {g.label}
                                    {g.subgroups.length === 1 ? ` · ${g.subgroups[0].tag}` : ""}
                                  </span>
                                  <span className="tabular-nums text-foreground/80">
                                    {masked ? "₱••••" : `${g.subtotal < 0 ? "-" : ""}${formatPeso(Math.abs(g.subtotal))}`}
                                  </span>
                                </div>
                                <div className="space-y-2.5">
                                  {g.subgroups.map((sg) => (
                                    <div key={sg.tag} className="space-y-1">
                                      {g.subgroups.length > 1 && (
                                        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/80">
                                          <span>{sg.tag}</span>
                                          <span className="tabular-nums">
                                            {masked
                                              ? "₱••••"
                                              : `${sg.subtotal < 0 ? "-" : ""}${formatPeso(Math.abs(sg.subtotal))}`}
                                          </span>
                                        </div>
                                      )}
                                      {sg.items.map((item) => (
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
                                      <div className="flex min-w-0 items-center gap-2">
                                        <PaymentMethodBadge method={p.method} className="size-5 rounded-md [&_svg]:size-3" />
                                        <span className="truncate text-muted-foreground">
                                          {p.title} · {p.meta}
                                        </span>
                                      </div>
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

            <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card shadow-xs">
              {accountDueRows.map((row) => (
                <NavLink
                  key={row.key}
                  href={`/installments?m=${cycle}`}
                  className="flex min-h-13 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300">
                      <CreditCard className="size-4" aria-hidden="true" />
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
                const isAllowance = isAllowanceExpense(bill);
                return (
                  <NavLink
                    key={bill.id}
                    href={`/bills?m=${cycle}`}
                    className="flex min-h-13 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-2xl",
                          isAllowance
                            ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300"
                            : bill.category === "recurring"
                              ? "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300"
                              : "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300",
                        )}
                      >
                        {isAllowance ? (
                          <HandCoins className="size-4" aria-hidden="true" />
                        ) : (
                          <ReceiptText className="size-4" aria-hidden="true" />
                        )}
                      </span>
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
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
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
              <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border/80 bg-card shadow-xs">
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
                      <div className="flex min-w-0 items-center gap-3">
                        <PaymentMethodBadge method={s.method} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {from} → {to}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {s.method}
                            {s.note ? ` · ${s.note}` : ""}
                          </p>
                        </div>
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
