import type { Centavos } from "./money";
import type { Expense, Settlement } from "./types";

/**
 * Monthly netting. Every expense creates debts from each split member to the
 * payer; settlements reduce them. Debts are then netted per pair so each pair
 * of people needs at most one transfer per cycle.
 */

export type PairDebt = {
  from: string; // debtor
  to: string; // creditor
  /** Net amount still owed after settlements (always > 0). */
  amount: Centavos;
  /** Net amount owed before any settlements this cycle (in this direction). */
  gross: Centavos;
  /** Settlements counted in this pair's direction (debtor → creditor). */
  settled: Centavos;
};

export type Ledger = {
  /** Positive = this member is owed money overall; negative = they owe. */
  net: Record<string, Centavos>;
  /** Outstanding pairwise debts after netting (only non-zero). */
  debts: PairDebt[];
  /** All pairs that had any activity, including settled ones. */
  pairs: PairDebt[];
};

type LedgerExpense = Pick<Expense, "paid_by_member_id" | "status" | "expense_splits">;
type LedgerSettlement = Pick<Settlement, "from_member_id" | "to_member_id" | "amount_centavos">;

function key(a: string, b: string): [string, string, 1 | -1] {
  return a < b ? [a, b, 1] : [b, a, -1];
}

export function computeLedger(
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[],
  memberIds: readonly string[],
): Ledger {
  // owed[lo|hi] > 0 means lo owes hi.
  const owed = new Map<string, Centavos>();
  const paid = new Map<string, Centavos>();
  const touched = new Set<string>();

  const add = (map: Map<string, Centavos>, debtor: string, creditor: string, amount: Centavos) => {
    if (debtor === creditor || amount === 0) return;
    const [lo, hi, sign] = key(debtor, creditor);
    const k = `${lo}|${hi}`;
    touched.add(k);
    map.set(k, (map.get(k) ?? 0) + sign * amount);
  };

  for (const e of expenses) {
    if (e.status === "draft") continue;
    for (const s of e.expense_splits) add(owed, s.member_id, e.paid_by_member_id, s.owed_centavos);
  }
  for (const s of settlements) add(paid, s.from_member_id, s.to_member_id, s.amount_centavos);

  const net: Record<string, Centavos> = Object.fromEntries(memberIds.map((id) => [id, 0]));
  const pairs: PairDebt[] = [];

  for (const k of touched) {
    const [lo, hi] = k.split("|");
    const gross = owed.get(k) ?? 0; // + lo owes hi
    const settledSigned = paid.get(k) ?? 0; // + lo paid hi
    const remaining = gross - settledSigned;

    // Direction follows the gross debt; fall back to the remaining balance.
    const loIsDebtor = gross !== 0 ? gross > 0 : remaining > 0;
    const from = loIsDebtor ? lo : hi;
    const to = loIsDebtor ? hi : lo;
    const dir = loIsDebtor ? 1 : -1;

    pairs.push({ from, to, amount: dir * remaining + 0, gross: dir * gross + 0, settled: dir * settledSigned + 0 });

    net[lo] = (net[lo] ?? 0) - remaining;
    net[hi] = (net[hi] ?? 0) + remaining;
  }

  // Normalise pairs so `amount` is always the positive outstanding direction.
  const normalised = pairs.map((p) =>
    p.amount < 0 ? { from: p.to, to: p.from, amount: -p.amount + 0, gross: -p.gross + 0, settled: -p.settled + 0 } : p,
  );
  const order = new Map(memberIds.map((id, i) => [id, i]));
  const rank = (p: PairDebt) => (order.get(p.from) ?? 99) * 100 + (order.get(p.to) ?? 99);
  normalised.sort((a, b) => rank(a) - rank(b));

  return { net, pairs: normalised, debts: normalised.filter((p) => p.amount > 0) };
}

export type PayStatus = "unpaid" | "partial" | "paid" | "overdue";

/** Settlement status for one pair in a cycle. */
export function pairStatus(pair: Pick<PairDebt, "amount" | "settled">, dueDateISO: string | null, todayISO: string): PayStatus {
  if (pair.amount <= 0) return "paid";
  if (dueDateISO && todayISO > dueDateISO) return "overdue";
  if (pair.settled > 0) return "partial";
  return "unpaid";
}

/** Pairs involving `memberId`, oriented from that member's point of view. */
export function balancesFor(ledger: Ledger, memberId: string): { other: string; amount: Centavos; pair: PairDebt }[] {
  return ledger.pairs
    .filter((p) => p.from === memberId || p.to === memberId)
    .map((p) => ({
      other: p.from === memberId ? p.to : p.from,
      // negative = memberId owes other, positive = other owes memberId
      amount: p.from === memberId ? -p.amount : p.amount,
      pair: p,
    }));
}
