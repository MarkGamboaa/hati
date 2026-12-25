"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check, Copy, CreditCard, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSettlement } from "@/app/actions";
import { MonthSwitcher } from "@/components/month-switcher";
import { SettleSheet, type SettlePreset } from "@/components/settle-sheet";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { dateInCycle, formatCycle, formatShortDate, ordinal, todayISO } from "@/lib/cycle";
import { formatPeso, sumCentavos } from "@/lib/money";
import { computeLedger, pairStatus } from "@/lib/netting";
import { formatSummaryText } from "@/lib/summary";
import type { BillingAccount, Expense, Household, Member, Settlement } from "@/lib/types";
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

export function HomeDashboard({ cycle, household, viewer, members, accounts, expenses, settlements }: Props) {
  const [settlePreset, setSettlePreset] = useState<SettlePreset | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDelete, startDelete] = useTransition();

  const today = todayISO();
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const ledger = useMemo(() => computeLedger(expenses, settlements, memberIds), [expenses, settlements, memberIds]);

  const spayAccount = useMemo(
    () => accounts.find((a) => /spay/i.test(a.name)) ?? accounts.find((a) => a.due_day !== null) ?? null,
    [accounts],
  );
  const cycleDueISO = spayAccount?.due_day ? dateInCycle(cycle, spayAccount.due_day) : null;

  const myNet = ledger.net[viewer.id] ?? 0;
  const totalSpend = useMemo(
    () => sumCentavos(expenses.filter((e) => e.status !== "draft").map((e) => e.total_centavos)),
    [expenses],
  );
  const spayTotal = useMemo(
    () => sumCentavos(expenses.filter((e) => e.category === "installment").map((e) => e.total_centavos)),
    [expenses],
  );
  const unpaidBills = useMemo(
    () => expenses.filter((e) => e.category !== "installment" && e.status !== "paid"),
    [expenses],
  );

  const openSettle = (fromMemberId: string, toMemberId: string, amountCentavos: number) => {
    setSettlePreset({ fromMemberId, toMemberId, amountCentavos });
    setSettleOpen(true);
  };

  const copySummary = async (member: Member) => {
    const text = formatSummaryText(member, { cycle, members, expenses, settlements, accounts });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(member.id);
      toast.success(`Copied ${member.display_name}'s ${formatCycle(cycle)} summary`);
      setTimeout(() => setCopiedId((cur) => (cur === member.id ? null : cur)), 1800);
    } catch {
      toast.error("Couldn't copy to clipboard.");
    }
  };

  const handleDeleteSettlement = (id: string) => {
    startDelete(async () => {
      const res = await deleteSettlement(id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Settlement removed");
    });
  };

  // Show other members first, then viewer for easy self-copy.
  const otherMembers = members.filter((m) => m.id !== viewer.id);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">{household.name}</h1>
          <p className="text-xs text-muted-foreground">Hi, {viewer.display_name}</p>
        </div>
        <MonthSwitcher cycle={cycle} />
      </header>

      {/* Primary Hero Card: Net Position */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="rounded-2xl border border-border bg-card p-5 shadow-2xs"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {myNet > 0 ? "You are owed" : myNet < 0 ? "You owe" : "Your net balance"}
            </p>
            <p
              className={cn(
                "mt-1 text-4xl font-semibold tracking-tight tabular-nums",
                myNet > 0 ? "text-positive" : myNet < 0 ? "text-negative" : "text-foreground",
              )}
            >
              {myNet === 0 ? "All settled" : formatPeso(Math.abs(myNet))}
            </p>
          </div>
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

        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Household total</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{formatPeso(totalSpend)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {spayAccount ? `${spayAccount.name}${spayAccount.due_day ? ` · due ${ordinal(spayAccount.due_day)}` : ""}` : "Installments"}
            </p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{formatPeso(spayTotal)}</p>
          </div>
        </div>
      </motion.section>

      {/* Member Balance Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Balances</h2>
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
              const memberNet = ledger.net[m.id] ?? 0;
              const viewerOwes = pair ? pair.from === viewer.id && pair.amount > 0 : false;
              const owesViewer = pair ? pair.to === viewer.id && pair.amount > 0 : false;
              const status = pair ? pairStatus(pair, cycleDueISO, today) : null;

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
                      ) : memberNet !== 0 ? (
                        <>
                          Cycle net:{" "}
                          <span className="font-medium tabular-nums">
                            {memberNet > 0 ? `owed ${formatPeso(memberNet)}` : `owes ${formatPeso(-memberNet)}`}
                          </span>
                        </>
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
          {spayTotal > 0 && (
            <Link
              href={`/installments?m=${cycle}`}
              className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <CreditCard className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{spayAccount?.name ?? "SPayLater"} total</p>
                  <p className="text-xs text-muted-foreground">
                    {cycleDueISO ? `Due ${formatShortDate(cycleDueISO)}` : formatCycle(cycle)}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{formatPeso(spayTotal)}</span>
            </Link>
          )}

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
      {settlements.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Payments recorded</h2>
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
            {settlements.map((s) => {
              const from = memberMap.get(s.from_member_id)?.display_name ?? "Member";
              const to = memberMap.get(s.to_member_id)?.display_name ?? "Member";
              const canDelete = viewer.role === "owner" || s.created_by_member_id === viewer.id;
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
                        disabled={pendingDelete}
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
        preset={settlePreset}
      />
    </div>
  );
}
