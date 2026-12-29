import { describe, expect, it } from "vitest";
import { allocateByWeights, formatPeso, parsePeso, sliceInstallments, splitEvenly, sumCentavos } from "./money";
import { resolveSplits } from "./split";
import { computeLedger } from "./netting";
import { addMonths, dateInCycle } from "./cycle";
import { formatHouseholdSummaryText, formatSummaryText } from "./summary";
import { isAllowanceExpense, type BillingAccount, type Expense, type Member } from "./types";

describe("money", () => {
  it("formats pesos exactly", () => {
    expect(formatPeso(74950)).toBe("₱749.50");
    expect(formatPeso(150000)).toBe("₱1,500.00");
    expect(formatPeso(-150000)).toBe("-₱1,500.00");
    expect(formatPeso(5)).toBe("₱0.05");
    expect(formatPeso(123456789)).toBe("₱1,234,567.89");
  });

  it("parses user input without floats", () => {
    expect(parsePeso("1,499")).toBe(149900);
    expect(parsePeso("749.5")).toBe(74950);
    expect(parsePeso("₱ 0.07")).toBe(7);
    expect(parsePeso("1.234")).toBeNull();
    expect(parsePeso("abc")).toBeNull();
  });

  it("splits evenly with deterministic leftovers", () => {
    expect(splitEvenly(100, ["a", "b", "c"])).toEqual({ a: 34, b: 33, c: 33 });
    expect(splitEvenly(149900, ["a", "b"])).toEqual({ a: 74950, b: 74950 });
    expect(splitEvenly(149901, ["a", "b"])).toEqual({ a: 74951, b: 74950 });
  });

  it("allocates by weights and always sums to total", () => {
    const r = allocateByWeights(100001, [
      { id: "a", weight: 3333 },
      { id: "b", weight: 3333 },
      { id: "c", weight: 3334 },
    ]);
    expect(r.a + r.b + r.c).toBe(100001);
  });

  it("slices installments with leftover on the first slice", () => {
    const s = sliceInstallments(1000000, 3);
    expect(s).toEqual([333334, 333333, 333333]);
    expect(sumCentavos(s)).toBe(1000000);
  });
});

describe("splits", () => {
  const all = ["mark", "sis", "mom"];
  it("equal among selected members, in household order", () => {
    expect(resolveSplits(100, { mode: "equal", shares: [{ member_id: "mom" }, { member_id: "mark" }] }, all)).toEqual([
      { member_id: "mark", owed_centavos: 50 },
      { member_id: "mom", owed_centavos: 50 },
    ]);
  });
  it("rejects exact amounts that don't add up", () => {
    expect(() =>
      resolveSplits(100, { mode: "exact", shares: [{ member_id: "mark", value: 40 }, { member_id: "sis", value: 50 }] }, all),
    ).toThrow();
  });
  it("percent split", () => {
    const r = resolveSplits(149900, { mode: "percent", shares: [{ member_id: "mark", value: 5000 }, { member_id: "sis", value: 5000 }] }, all);
    expect(r.map((x) => x.owed_centavos)).toEqual([74950, 74950]);
  });
});

describe("cycle", () => {
  it("adds months across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(dateInCycle("2027-02", 31)).toBe("2027-02-28");
  });
});

const members: Member[] = [
  { id: "mark", household_id: "h", auth_user_id: null, email: "m@x", display_name: "Mark", role: "owner", avatar_url: null, sort_order: 0 },
  { id: "sis", household_id: "h", auth_user_id: null, email: "s@x", display_name: "Sister", role: "member", avatar_url: null, sort_order: 1 },
  { id: "mom", household_id: "h", auth_user_id: null, email: "o@x", display_name: "Mom", role: "member", avatar_url: null, sort_order: 2 },
];

function exp(partial: Partial<Expense> & Pick<Expense, "id" | "title" | "total_centavos" | "paid_by_member_id" | "expense_splits">): Expense {
  return {
    household_id: "h",
    billing_account_id: null,
    expense_date: "2026-12-01",
    cycle_month: "2026-12",
    due_date: null,
    category: "one_off",
    template_id: null,
    installment_group_id: null,
    installment_no: null,
    installment_total: null,
    status: "unpaid",
    notes: null,
    created_by_member_id: null,
    created_at: "",
    ...partial,
  };
}

// The worked example from the spec.
const spay: BillingAccount = { id: "spay", household_id: "h", name: "SPayLater", cutoff_day: 5, due_day: 27 };
const expenses: Expense[] = [
  exp({ id: "1", title: "Order X", total_centavos: 150000, paid_by_member_id: "mark", category: "installment", billing_account_id: "spay", installment_no: 2, installment_total: 6, expense_splits: [{ member_id: "sis", owed_centavos: 150000 }] }),
  exp({ id: "2", title: "Order Y", total_centavos: 100000, paid_by_member_id: "mark", category: "installment", billing_account_id: "spay", installment_no: 1, installment_total: 3, expense_splits: [{ member_id: "mom", owed_centavos: 100000 }] }),
  exp({ id: "3", title: "DITO Broadband", total_centavos: 149900, paid_by_member_id: "mark", category: "recurring", expense_splits: [{ member_id: "mark", owed_centavos: 74950 }, { member_id: "sis", owed_centavos: 74950 }] }),
  exp({ id: "4", title: "Meralco", total_centavos: 300000, paid_by_member_id: "sis", category: "recurring", expense_splits: [{ member_id: "mark", owed_centavos: 150000 }, { member_id: "sis", owed_centavos: 150000 }] }),
  exp({ id: "5", title: "Draft water", total_centavos: 0, paid_by_member_id: "mark", status: "draft", expense_splits: [] }),
];

describe("netting", () => {
  it("reproduces the spec example", () => {
    const ledger = computeLedger(expenses, [], ["mark", "sis", "mom"]);
    expect(ledger.debts).toEqual([
      { from: "sis", to: "mark", amount: 74950, gross: 74950, settled: 0 },
      { from: "mom", to: "mark", amount: 100000, gross: 100000, settled: 0 },
    ]);
    expect(ledger.net).toEqual({ mark: 174950, sis: -74950, mom: -100000 });
  });

  it("applies partial settlements", () => {
    const ledger = computeLedger(expenses, [{ from_member_id: "mom", to_member_id: "mark", amount_centavos: 40000 }], ["mark", "sis", "mom"]);
    const mom = ledger.pairs.find((p) => p.from === "mom");
    expect(mom).toEqual({ from: "mom", to: "mark", amount: 60000, gross: 100000, settled: 40000 });
  });

  it("marks fully settled pairs as zero", () => {
    const ledger = computeLedger(expenses, [{ from_member_id: "sis", to_member_id: "mark", amount_centavos: 74950 }], ["mark", "sis", "mom"]);
    expect(ledger.debts.find((d) => d.from === "sis")).toBeUndefined();
  });
  it("handles 100% personal self-paid bills with zero debts created", () => {
    const personal = [
      exp({
        id: "p1",
        title: "BPI Credit Card",
        total_centavos: 1250000,
        paid_by_member_id: "sis",
        expense_splits: [{ member_id: "sis", owed_centavos: 1250000 }],
      }),
    ];
    const ledger = computeLedger(personal, [], ["mark", "sis", "mom"]);
    expect(ledger.debts).toEqual([]);
    expect(ledger.pairs).toEqual([]);
    expect(ledger.net).toEqual({ mark: 0, sis: 0, mom: 0 });
  });

  it("keeps separate pairs isolated (Mark↔Sis vs Sis↔Mom)", () => {
    const multi = [
      exp({
        id: "a",
        title: "Mark SPayLater",
        total_centavos: 100000,
        paid_by_member_id: "mark",
        expense_splits: [{ member_id: "sis", owed_centavos: 100000 }],
      }),
      exp({
        id: "b",
        title: "Groceries",
        total_centavos: 400000,
        paid_by_member_id: "sis",
        expense_splits: [
          { member_id: "sis", owed_centavos: 200000 },
          { member_id: "mom", owed_centavos: 200000 },
        ],
      }),
    ];
    const ledger = computeLedger(multi, [], ["mark", "sis", "mom"]);
    expect(ledger.debts).toEqual([
      { from: "sis", to: "mark", amount: 100000, gross: 100000, settled: 0 },
      { from: "mom", to: "sis", amount: 200000, gross: 200000, settled: 0 },
    ]);
    // Sister owes Mark ₱1,000 AND Mom owes Sister ₱2,000 (not collapsed into one bogus transfer).
    expect(ledger.net).toEqual({ mark: 100000, sis: 100000, mom: -200000 });
  });

  it("handles overpayment cleanly by flipping remaining direction", () => {
    const ledger = computeLedger(
      [exp({ id: "o", title: "Snacks", total_centavos: 50000, paid_by_member_id: "mark", expense_splits: [{ member_id: "sis", owed_centavos: 50000 }] })],
      [{ from_member_id: "sis", to_member_id: "mark", amount_centavos: 60000 }],
      ["mark", "sis"],
    );
    expect(ledger.debts).toEqual([{ from: "mark", to: "sis", amount: 10000, gross: -50000, settled: -60000 }]);
  });
});

describe("summary", () => {
  it("groups Messenger breakdown by category and split type", () => {
    const text = formatSummaryText(members[1], { cycle: "2026-12", members, expenses, settlements: [], accounts: [spay] });
    expect(text).toBe(
      [
        "Dec 2026 Breakdown — Sister",
        "",
        "SPayLater · Full (₱1,500.00)",
        "• Order X (2/6): ₱1,500.00",
        "",
        "Bills · 50/50 (-₱750.50)",
        "• DITO Broadband: ₱749.50",
        "• Less: Meralco (paid for Mark): -₱1,500.00",
        "",
        "Net due to Mark: ₱749.50 (SPayLater due on the 27th)",
      ].join("\n"),
    );
  });

  it("sub-groups mixed Full and 50/50 items under One-Off", () => {
    const mixed = [
      exp({
        id: "f1",
        title: "Ikea Bedframe",
        category: "one_off",
        paid_by_member_id: "mark",
        total_centavos: 599900,
        expense_splits: [{ member_id: "sis", owed_centavos: 599900 }],
      }),
      exp({
        id: "h1",
        title: "Conti's Cake",
        category: "one_off",
        paid_by_member_id: "mark",
        total_centavos: 244500,
        expense_splits: [
          { member_id: "mark", owed_centavos: 122250 },
          { member_id: "sis", owed_centavos: 122250 },
        ],
      }),
    ];
    const text = formatSummaryText(members[1], { cycle: "2026-12", members, expenses: mixed, settlements: [], accounts: [] });
    expect(text).toBe(
      [
        "Dec 2026 Breakdown — Sister",
        "",
        "Expenses (₱7,221.50)",
        "  Full (₱5,999.00)",
        "  • Ikea Bedframe: ₱5,999.00",
        "  50/50 (₱1,222.50)",
        "  • Conti's Cake: ₱1,222.50",
        "",
        "Net due to Mark: ₱7,221.50",
      ].join("\n"),
    );
  });

  it("includes partial settlements in summary and updates net", () => {
    const text = formatSummaryText(members[1], {
      cycle: "2026-12",
      members,
      expenses,
      settlements: [
        {
          id: "s1",
          household_id: "h",
          from_member_id: "sis",
          to_member_id: "mark",
          amount_centavos: 24950,
          cycle_month: "2026-12",
          method: "MariBank",
          settled_at: "",
          note: null,
          created_by_member_id: "sis",
        },
      ],
      accounts: [spay],
    });
    expect(text).toContain("• Less: paid to Mark via MariBank: -₱249.50");
    expect(text).toContain("Net due to Mark: ₱500.00");
  });

  it("formats household summary across all pairs", () => {
    const text = formatHouseholdSummaryText("Home", { cycle: "2026-12", members, expenses, settlements: [], accounts: [spay] });
    expect(text).toContain("• Sister → Mark: ₱749.50");
    expect(text).toContain("• Mom → Mark: ₱1,000.00");
  });
});

describe("isAllowanceExpense", () => {
  it("detects recurring single-giver allowances and excludes shared bills", () => {
    const allowance = exp({
      id: "al1",
      title: "Maurice Allowance (5th)",
      category: "recurring",
      paid_by_member_id: "mark",
      total_centavos: 250000,
      expense_splits: [{ member_id: "sis", owed_centavos: 250000 }],
    });
    const sharedBill = exp({
      id: "b1",
      title: "Meralco",
      category: "recurring",
      paid_by_member_id: "mark",
      total_centavos: 300000,
      expense_splits: [
        { member_id: "mark", owed_centavos: 150000 },
        { member_id: "sis", owed_centavos: 150000 },
      ],
    });
    expect(isAllowanceExpense(allowance)).toBe(true);
    expect(isAllowanceExpense(sharedBill)).toBe(false);
  });
});
