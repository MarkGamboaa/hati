import { formatPeso, type Centavos } from "./money";
import { formatCycle, ordinal } from "./cycle";
import { shareLabel } from "./split";
import { isAllowanceExpense, type BillingAccount, type Expense, type Member, type Settlement } from "./types";

export type BreakdownLine = {
  label: string;
  /** Positive = adds to what the viewer owes the counterparty. */
  amount: Centavos;
  groupKey: string;
  groupLabel: string;
  splitTag: string | null;
};

export type BreakdownSection = {
  other: Member;
  lines: BreakdownLine[];
  /** Positive = viewer owes `other`; negative = `other` owes viewer. */
  net: Centavos;
  dueNote: string | null;
};

type Ctx = {
  cycle: string;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  accounts: BillingAccount[];
};

function computeSplitTag(e: Expense, share: Centavos): string {
  const nonZero = e.expense_splits.filter((sp) => sp.owed_centavos > 0);
  if (nonZero.length <= 1 || share >= e.total_centavos) return "Full";
  const amounts = nonZero.map((sp) => sp.owed_centavos);
  const isEven = Math.max(...amounts) - Math.min(...amounts) <= 1;
  if (isEven && nonZero.length === 2) return "50/50";
  if (isEven) return `${nonZero.length}-way`;
  return shareLabel(share, e.total_centavos);
}

function categoryGroup(e: Expense, accounts: Map<string, BillingAccount>): { key: string; label: string } {
  if (e.category === "installment") {
    const acct = e.billing_account_id ? accounts.get(e.billing_account_id) : null;
    return acct ? { key: `acct:${acct.id}`, label: acct.name } : { key: "installment", label: "Installments" };
  }
  if (isAllowanceExpense(e)) return { key: "allowance", label: "Allowance" };
  if (e.category === "recurring") return { key: "recurring", label: "Bills" };
  return { key: "one_off", label: "Expenses" };
}

function itemLabel(e: Expense): string {
  if (e.category === "installment" && e.installment_no && e.installment_total) {
    return `${e.title} (${e.installment_no}/${e.installment_total})`;
  }
  return e.title;
}

function splitRank(tag: string): number {
  if (tag === "Full") return 0;
  if (tag === "50/50") return 1;
  if (tag.endsWith("-way")) return 2;
  return 3;
}

/** Line-by-line breakdown of how `viewerId` and each other member net out. */
export function buildBreakdown(viewerId: string, ctx: Ctx): BreakdownSection[] {
  const accounts = new Map(ctx.accounts.map((a) => [a.id, a]));
  const sections: BreakdownSection[] = [];

  for (const other of ctx.members) {
    if (other.id === viewerId) continue;
    const lines: BreakdownLine[] = [];
    const dueDays = new Set<string>();

    for (const e of ctx.expenses) {
      if (e.status === "draft") continue;
      if (e.paid_by_member_id === other.id) {
        const mine = e.expense_splits.find((s) => s.member_id === viewerId);
        if (mine && mine.owed_centavos > 0) {
          const grp = categoryGroup(e, accounts);
          lines.push({
            label: itemLabel(e),
            amount: mine.owed_centavos,
            groupKey: grp.key,
            groupLabel: grp.label,
            splitTag: computeSplitTag(e, mine.owed_centavos),
          });
          const acct = e.billing_account_id ? accounts.get(e.billing_account_id) : null;
          if (e.category === "installment" && acct?.due_day) dueDays.add(`${acct.name} due on the ${ordinal(acct.due_day)}`);
        }
      } else if (e.paid_by_member_id === viewerId) {
        const theirs = e.expense_splits.find((s) => s.member_id === other.id);
        if (theirs && theirs.owed_centavos > 0) {
          const grp = categoryGroup(e, accounts);
          lines.push({
            label: `Less: ${itemLabel(e)} (paid for ${other.display_name})`,
            amount: -theirs.owed_centavos,
            groupKey: grp.key,
            groupLabel: grp.label,
            splitTag: computeSplitTag(e, theirs.owed_centavos),
          });
        }
      }
    }

    for (const s of ctx.settlements) {
      if (s.from_member_id === viewerId && s.to_member_id === other.id) {
        lines.push({
          label: `Less: paid to ${other.display_name} via ${s.method}${s.note ? ` (${s.note})` : ""}`,
          amount: -s.amount_centavos,
          groupKey: "__payments__",
          groupLabel: "Payments",
          splitTag: null,
        });
      } else if (s.from_member_id === other.id && s.to_member_id === viewerId) {
        lines.push({
          label: `Received from ${other.display_name} via ${s.method}${s.note ? ` (${s.note})` : ""}`,
          amount: s.amount_centavos,
          groupKey: "__payments__",
          groupLabel: "Payments",
          splitTag: null,
        });
      }
    }

    if (lines.length === 0) continue;
    const net = lines.reduce((acc, l) => acc + l.amount, 0);
    sections.push({ other, lines, net, dueNote: dueDays.size ? [...dueDays].join(", ") : null });
  }

  return sections;
}

/** Plain-text receipt for Messenger / Viber, grouped by category and split type (Full vs 50/50). */
export function formatSummaryText(viewer: Member, ctx: Ctx): string {
  const sections = buildBreakdown(viewer.id, ctx);
  const header = `${formatCycle(ctx.cycle)} Breakdown — ${viewer.display_name}`;
  if (sections.length === 0) return `${header}\nNothing shared this month.`;

  const blocks = sections.map((s) => {
    const groups = new Map<string, { label: string; lines: BreakdownLine[]; subtotal: Centavos }>();
    const paymentLines: BreakdownLine[] = [];

    for (const line of s.lines) {
      if (line.groupKey === "__payments__") {
        paymentLines.push(line);
        continue;
      }
      const g = groups.get(line.groupKey) ?? { label: line.groupLabel, lines: [], subtotal: 0 };
      g.lines.push(line);
      g.subtotal += line.amount;
      groups.set(line.groupKey, g);
    }

    const parts: string[] = [];
    for (const g of groups.values()) {
      const buckets = new Map<string, { tag: string; lines: BreakdownLine[]; subtotal: Centavos }>();
      for (const l of g.lines) {
        const tag = l.splitTag ?? "Full";
        const b = buckets.get(tag) ?? { tag, lines: [], subtotal: 0 };
        b.lines.push(l);
        b.subtotal += l.amount;
        buckets.set(tag, b);
      }
      const subgroups = [...buckets.values()].sort(
        (a, b) => splitRank(a.tag) - splitRank(b.tag) || a.tag.localeCompare(b.tag),
      );

      if (subgroups.length === 1) {
        const sg = subgroups[0];
        const rows = sg.lines.map((l) => `• ${l.label}: ${formatPeso(l.amount)}`).join("\n");
        parts.push(`${g.label} · ${sg.tag} (${formatPeso(g.subtotal)})\n${rows}`);
      } else {
        const subBlocks = subgroups
          .map((sg) => {
            const rows = sg.lines.map((l) => `  • ${l.label}: ${formatPeso(l.amount)}`).join("\n");
            return `  ${sg.tag} (${formatPeso(sg.subtotal)})\n${rows}`;
          })
          .join("\n");
        parts.push(`${g.label} (${formatPeso(g.subtotal)})\n${subBlocks}`);
      }
    }

    if (paymentLines.length > 0) {
      const rows = paymentLines.map((l) => `• ${l.label}: ${formatPeso(l.amount)}`).join("\n");
      parts.push(`Payments\n${rows}`);
    }

    let footer: string;
    if (s.net > 0) footer = `Net due to ${s.other.display_name}: ${formatPeso(s.net)}`;
    else if (s.net < 0) footer = `Net due from ${s.other.display_name}: ${formatPeso(-s.net)}`;
    else footer = `All square with ${s.other.display_name}`;
    if (s.dueNote && s.net > 0) footer += ` (${s.dueNote})`;

    return `${parts.join("\n\n")}\n\n${footer}`;
  });

  return `${header}\n\n${blocks.join("\n\n")}`;
}

/** Plain-text overview of every pairwise transfer in the household for a family group chat. */
export function formatHouseholdSummaryText(householdName: string, ctx: Ctx): string {
  const memberMap = new Map(ctx.members.map((m) => [m.id, m]));
  const sectionsByMember = ctx.members
    .map((m) => ({
      member: m,
      owes: buildBreakdown(m.id, ctx).filter((s) => s.net > 0),
    }))
    .filter((x) => x.owes.length > 0);

  const header = `${formatCycle(ctx.cycle)} Summary — ${householdName}`;
  if (sectionsByMember.length === 0) return `${header}\nEveryone is settled for this month.`;

  const lines = sectionsByMember.flatMap(({ member, owes }) =>
    owes.map((s) => {
      const otherName = memberMap.get(s.other.id)?.display_name ?? s.other.display_name;
      const due = s.dueNote ? ` (${s.dueNote})` : "";
      return `• ${member.display_name} → ${otherName}: ${formatPeso(s.net)}${due}`;
    }),
  );

  return `${header}\n${lines.join("\n")}`;
}
