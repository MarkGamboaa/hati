import { allocateByWeights, splitEvenly, sumCentavos, type Centavos } from "./money";
import type { ExpenseSplit, SplitRule } from "./types";

export class SplitError extends Error {}

/**
 * Turn a split rule into concrete per-member centavo amounts that always add
 * up to `total`. `allMemberIds` (household order) is used when an equal split
 * lists no members.
 */
export function resolveSplits(total: Centavos, rule: SplitRule, allMemberIds: readonly string[]): ExpenseSplit[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new SplitError("Enter a valid amount.");
  const ordered = (ids: string[]) => allMemberIds.filter((id) => ids.includes(id));

  switch (rule.mode) {
    case "equal": {
      const ids = rule.shares.length ? ordered(rule.shares.map((s) => s.member_id)) : [...allMemberIds];
      if (ids.length === 0) throw new SplitError("Pick at least one person to split with.");
      const amounts = splitEvenly(total, ids);
      return ids.map((id) => ({ member_id: id, owed_centavos: amounts[id] }));
    }
    case "full": {
      const id = rule.shares[0]?.member_id;
      if (!id || rule.shares.length !== 1) throw new SplitError("Pick who carries the full amount.");
      return [{ member_id: id, owed_centavos: total }];
    }
    case "exact": {
      const rows = rule.shares
        .filter((s) => (s.value ?? 0) > 0)
        .map((s) => ({ member_id: s.member_id, owed_centavos: s.value ?? 0 }));
      const sum = sumCentavos(rows.map((r) => r.owed_centavos));
      if (rows.length === 0) throw new SplitError("Enter at least one amount.");
      if (sum !== total) throw new SplitError("Exact amounts must add up to the total.");
      return rows;
    }
    case "percent": {
      const rows = rule.shares.filter((s) => (s.value ?? 0) > 0);
      const bps = rows.reduce((acc, s) => acc + (s.value ?? 0), 0);
      if (rows.length === 0) throw new SplitError("Enter at least one percentage.");
      if (bps !== 10000) throw new SplitError("Percentages must add up to 100%.");
      const amounts = allocateByWeights(
        total,
        rows.map((s) => ({ id: s.member_id, weight: s.value ?? 0 })),
      );
      return rows.map((s) => ({ member_id: s.member_id, owed_centavos: amounts[s.member_id] }));
    }
  }
}

/** Short human label for a member's share, e.g. "50%" or "100%". */
export function shareLabel(owed: Centavos, total: Centavos): string {
  if (total <= 0) return "—";
  const pct = Math.round((owed * 1000) / total) / 10;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)}%`;
}
