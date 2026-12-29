import type { Centavos } from "./money";

export type Role = "owner" | "member";
export type ExpenseCategory = "recurring" | "installment" | "one_off";
export type ExpenseStatus = "draft" | "unpaid" | "partial" | "paid";
export type SettlementMethod = "GCash" | "Maya" | "MariBank" | "GoTyme" | "Bank Transfer" | "Cash";
export const SETTLEMENT_METHODS: SettlementMethod[] = ["GCash", "Maya", "MariBank", "GoTyme", "Bank Transfer", "Cash"];

export type SplitMode = "equal" | "exact" | "percent" | "full";

/** Stored in recurring_templates.default_splits_json / installment_plans.split_json. */
export type SplitRule = {
  mode: SplitMode;
  /**
   * equal: members taking part (empty = everyone)
   * exact: value = centavos per member
   * percent: value = basis points (10000 = 100%)
   * full: exactly one member carries 100%
   */
  shares: { member_id: string; value?: number }[];
  /** Optional second day of the month (1..31) for twice-a-month templates (e.g. 5th & 20th). */
  second_day?: number | null;
};

export type Household = { id: string; name: string };

export type Member = {
  id: string;
  household_id: string;
  auth_user_id: string | null;
  email: string;
  display_name: string;
  role: Role;
  avatar_url: string | null;
  sort_order: number;
};

export type BillingAccount = {
  id: string;
  household_id: string;
  owner_member_id?: string | null;
  name: string;
  cutoff_day: number | null;
  due_day: number | null;
};

export type RecurringTemplate = {
  id: string;
  household_id: string;
  title: string;
  default_payer_id: string;
  billing_day: number;
  default_splits_json: SplitRule;
  default_amount_centavos: Centavos | null;
  is_active: boolean;
};

export type InstallmentPlan = {
  id: string;
  household_id: string;
  title: string;
  principal_centavos: Centavos;
  fee_centavos: Centavos;
  term_months: number;
  first_cycle_month: string;
  paid_by_member_id: string;
  billing_account_id: string | null;
  split_json: SplitRule;
  created_at: string;
};

export type ExpenseSplit = { id?: string; expense_id?: string; member_id: string; owed_centavos: Centavos };

export type Expense = {
  id: string;
  household_id: string;
  title: string;
  total_centavos: Centavos;
  paid_by_member_id: string;
  billing_account_id: string | null;
  expense_date: string;
  cycle_month: string;
  due_date: string | null;
  category: ExpenseCategory;
  template_id: string | null;
  installment_group_id: string | null;
  installment_no: number | null;
  installment_total: number | null;
  status: ExpenseStatus;
  notes: string | null;
  created_by_member_id: string | null;
  created_at: string;
  expense_splits: ExpenseSplit[];
};

export type Settlement = {
  id: string;
  household_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_centavos: Centavos;
  cycle_month: string;
  method: SettlementMethod;
  settled_at: string;
  note: string | null;
  created_by_member_id: string | null;
};

export type AllowedEmail = {
  email: string;
  household_id: string;
  role: Role;
  display_name: string | null;
};

/**
 * Identifies an intra-household allowance transfer (recurring entry with a
 * single 100% split owed by another member and "allowance" in its title).
 * Allowances participate in balance netting, but are excluded from Total Spend.
 */
export function isAllowanceExpense(
  e: Pick<Expense, "category" | "title" | "paid_by_member_id" | "expense_splits">,
): boolean {
  if (e.category !== "recurring") return false;
  if (!/allowance/i.test(e.title)) return false;
  const activeSplits = e.expense_splits.filter((s) => s.owed_centavos > 0);
  return activeSplits.length === 1 && activeSplits[0].member_id !== e.paid_by_member_id;
}
