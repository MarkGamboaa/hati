import { formatPeso, type Centavos } from "./money";
import { formatCycle, ordinal } from "./cycle";
import { shareLabel } from "./split";
import type { BillingAccount, Expense, Member, Settlement } from "./types";

export type BreakdownLine = {
  label: string;
  /** Positive = adds to what the viewer owes the counterparty. */
  amount: Centavos;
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

function expenseLabel(e: Expense, accounts: Map<string, BillingAccount>, share: string): string {
  if (e.category === "installment") {
    const account = e.billing_account_id ? accounts.get(e.billing_account_id)?.name : null;
    const progress = e.installment_no && e.installment_total ? `, ${e.installment_no}/${e.installment_total}` : "";
    const pct = share === "100%" ? "" : `, ${share}`;
    return account ? `${account} (${e.title}${progress}${pct})` : `${e.title} (${progress.slice(2) || "1/1"}${pct})`;
  }
  return `${e.title} (${share})`;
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
          lines.push({ label: expenseLabel(e, accounts, shareLabel(mine.owed_centavos, e.total_centavos)), amount: mine.owed_centavos });
          const acct = e.billing_account_id ? accounts.get(e.billing_account_id) : null;
          if (e.category === "installment" && acct?.due_day) dueDays.add(`${acct.name} due on the ${ordinal(acct.due_day)}`);
        }
      } else if (e.paid_by_member_id === viewerId) {
        const theirs = e.expense_splits.find((s) => s.member_id === other.id);
        if (theirs && theirs.owed_centavos > 0) {
          lines.push({
            label: `Less: ${e.title} paid for ${other.display_name} (${shareLabel(theirs.owed_centavos, e.total_centavos)})`,
            amount: -theirs.owed_centavos,
          });
        }
      }
    }

    for (const s of ctx.settlements) {
      if (s.from_member_id === viewerId && s.to_member_id === other.id) {
        lines.push({ label: `Less: paid to ${other.display_name} via ${s.method}`, amount: -s.amount_centavos });
      } else if (s.from_member_id === other.id && s.to_member_id === viewerId) {
        lines.push({ label: `Received from ${other.display_name} via ${s.method}`, amount: s.amount_centavos });
      }
    }

    if (lines.length === 0) continue;
    const net = lines.reduce((acc, l) => acc + l.amount, 0);
    sections.push({ other, lines, net, dueNote: dueDays.size ? [...dueDays].join(", ") : null });
  }

  return sections;
}

/** Plain-text receipt for Messenger / Viber. */
export function formatSummaryText(viewer: Member, ctx: Ctx): string {
  const sections = buildBreakdown(viewer.id, ctx);
  const header = `${formatCycle(ctx.cycle)} Breakdown — ${viewer.display_name}`;
  if (sections.length === 0) return `${header}\nNothing shared this month.`;

  const blocks = sections.map((s) => {
    const body = s.lines.map((l) => `• ${l.label}: ${formatPeso(l.amount)}`).join("\n");
    let footer: string;
    if (s.net > 0) footer = `Net due to ${s.other.display_name}: ${formatPeso(s.net)}`;
    else if (s.net < 0) footer = `Net due from ${s.other.display_name}: ${formatPeso(-s.net)}`;
    else footer = `All square with ${s.other.display_name}`;
    if (s.dueNote && s.net > 0) footer += ` (${s.dueNote})`;
    return `${body}\n${footer}`;
  });

  return `${header}\n${blocks.join("\n\n")}`;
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
