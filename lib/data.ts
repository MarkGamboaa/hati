import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type {
  AllowedEmail,
  BillingAccount,
  Expense,
  Household,
  InstallmentPlan,
  Member,
  RecurringTemplate,
  Settlement,
} from "./types";

/**
 * Data Access Layer. Every read verifies the session (getClaims) and resolves
 * the caller's member row; RLS enforces the same rules in Postgres.
 */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: member, error } = await supabase
    .from("members")
    .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
    .eq("auth_user_id", userId)
    .maybeSingle<Member>();
  if (error) {
    console.error("[Hati] Failed to load member for user", userId, error);
    throw new Error(`Could not load your profile: ${error.message}`);
  }
  if (!member) redirect("/no-access");

  return { supabase, member, userId };
});

export const getHouseholdBase = cache(async () => {
  const { supabase, member } = await getViewer();
  const hid = member.household_id;
  const [household, members, accounts] = await Promise.all([
    supabase.from("households").select("id, name").eq("id", hid).single<Household>(),
    supabase
      .from("members")
      .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
      .eq("household_id", hid)
      .order("sort_order")
      .order("created_at")
      .overrideTypes<Member[], { merge: false }>(),
    supabase
      .from("billing_accounts")
      .select("id, household_id, owner_member_id, name, cutoff_day, due_day")
      .eq("household_id", hid)
      .order("name")
      .overrideTypes<BillingAccount[], { merge: false }>(),
  ]);
  if (members.error) throw new Error(members.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
  };
});

const EXPENSE_SELECT =
  "id, household_id, title, total_centavos, paid_by_member_id, billing_account_id, expense_date, cycle_month, due_date, category, template_id, installment_group_id, installment_no, installment_total, status, notes, created_by_member_id, created_at, expense_splits(member_id, owed_centavos)";

/** Single parallel fan-out after getViewer() — avoids sequential base → cycle waterfall. */
export const getCycleData = cache(async (cycle: string, opts: { includeTemplates?: boolean } = {}) => {
  const { supabase, member } = await getViewer();
  const hid = member.household_id;
  const [household, members, accounts, expenses, settlements, templates] = await Promise.all([
    supabase.from("households").select("id, name").eq("id", hid).single<Household>(),
    supabase
      .from("members")
      .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
      .eq("household_id", hid)
      .order("sort_order")
      .order("created_at")
      .overrideTypes<Member[], { merge: false }>(),
    supabase
      .from("billing_accounts")
      .select("id, household_id, owner_member_id, name, cutoff_day, due_day")
      .eq("household_id", hid)
      .order("name")
      .overrideTypes<BillingAccount[], { merge: false }>(),
    supabase
      .from("expenses")
      .select(EXPENSE_SELECT)
      .eq("household_id", hid)
      .eq("cycle_month", cycle)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at")
      .overrideTypes<Expense[], { merge: false }>(),
    supabase
      .from("settlements")
      .select("id, household_id, from_member_id, to_member_id, amount_centavos, cycle_month, method, settled_at, note, created_by_member_id")
      .eq("household_id", hid)
      .eq("cycle_month", cycle)
      .order("settled_at", { ascending: false })
      .overrideTypes<Settlement[], { merge: false }>(),
    opts.includeTemplates
      ? supabase
          .from("recurring_templates")
          .select("id, household_id, title, default_payer_id, billing_day, default_splits_json, default_amount_centavos, is_active")
          .eq("household_id", hid)
          .order("title")
          .overrideTypes<RecurringTemplate[], { merge: false }>()
      : Promise.resolve({ data: [] as RecurringTemplate[], error: null }),
  ]);
  if (members.error) throw new Error(members.error.message);
  if (expenses.error) throw new Error(expenses.error.message);
  if (settlements.error) throw new Error(settlements.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
    cycle,
    expenses: expenses.data ?? [],
    settlements: settlements.data ?? [],
    templates: templates.data ?? [],
  };
});

/** Single parallel fan-out after getViewer() for Installments. */
export const getInstallments = cache(async () => {
  const { supabase, member } = await getViewer();
  const hid = member.household_id;
  const [household, members, accounts, plans, slices] = await Promise.all([
    supabase.from("households").select("id, name").eq("id", hid).single<Household>(),
    supabase
      .from("members")
      .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
      .eq("household_id", hid)
      .order("sort_order")
      .order("created_at")
      .overrideTypes<Member[], { merge: false }>(),
    supabase
      .from("billing_accounts")
      .select("id, household_id, owner_member_id, name, cutoff_day, due_day")
      .eq("household_id", hid)
      .order("name")
      .overrideTypes<BillingAccount[], { merge: false }>(),
    supabase
      .from("installment_plans")
      .select("id, household_id, title, principal_centavos, fee_centavos, term_months, first_cycle_month, paid_by_member_id, billing_account_id, split_json, created_at")
      .eq("household_id", hid)
      .order("created_at", { ascending: false })
      .overrideTypes<InstallmentPlan[], { merge: false }>(),
    supabase
      .from("expenses")
      .select(EXPENSE_SELECT)
      .eq("household_id", hid)
      .eq("category", "installment")
      .order("cycle_month")
      .overrideTypes<Expense[], { merge: false }>(),
  ]);
  if (members.error) throw new Error(members.error.message);
  if (plans.error) throw new Error(plans.error.message);
  if (slices.error) throw new Error(slices.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
    plans: plans.data ?? [],
    slices: slices.data ?? [],
  };
});

/** Single parallel fan-out after getViewer() for Settings. */
export const getSettingsData = cache(async () => {
  const { supabase, member } = await getViewer();
  const hid = member.household_id;
  const isOwner = member.role === "owner";
  const [household, members, accounts, templates, invites] = await Promise.all([
    supabase.from("households").select("id, name").eq("id", hid).single<Household>(),
    supabase
      .from("members")
      .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
      .eq("household_id", hid)
      .order("sort_order")
      .order("created_at")
      .overrideTypes<Member[], { merge: false }>(),
    supabase
      .from("billing_accounts")
      .select("id, household_id, owner_member_id, name, cutoff_day, due_day")
      .eq("household_id", hid)
      .order("name")
      .overrideTypes<BillingAccount[], { merge: false }>(),
    supabase
      .from("recurring_templates")
      .select("id, household_id, title, default_payer_id, billing_day, default_splits_json, default_amount_centavos, is_active")
      .eq("household_id", hid)
      .order("title")
      .overrideTypes<RecurringTemplate[], { merge: false }>(),
    isOwner
      ? supabase
          .from("allowed_emails")
          .select("email, household_id, role, display_name")
          .eq("household_id", hid)
          .order("created_at")
          .overrideTypes<AllowedEmail[], { merge: false }>()
      : Promise.resolve({ data: [] as AllowedEmail[], error: null }),
  ]);
  if (members.error) throw new Error(members.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
    isOwner,
    templates: templates.data ?? [],
    invites: invites.data ?? [],
  };
});

export const getPaymentHistory = cache(async () => {
  const { supabase, member } = await getViewer();
  const hid = member.household_id;
  const [household, members, accounts, settlements] = await Promise.all([
    supabase.from("households").select("id, name").eq("id", hid).single<Household>(),
    supabase
      .from("members")
      .select("id, household_id, auth_user_id, email, display_name, role, avatar_url, sort_order")
      .eq("household_id", hid)
      .order("sort_order")
      .order("created_at")
      .overrideTypes<Member[], { merge: false }>(),
    supabase
      .from("billing_accounts")
      .select("id, household_id, owner_member_id, name, cutoff_day, due_day")
      .eq("household_id", hid)
      .order("name")
      .overrideTypes<BillingAccount[], { merge: false }>(),
    supabase
      .from("settlements")
      .select("id, household_id, from_member_id, to_member_id, amount_centavos, cycle_month, method, settled_at, note, created_by_member_id")
      .eq("household_id", hid)
      .order("cycle_month", { ascending: false })
      .order("settled_at", { ascending: false })
      .overrideTypes<Settlement[], { merge: false }>(),
  ]);
  if (members.error) throw new Error(members.error.message);
  if (settlements.error) throw new Error(settlements.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
    settlements: settlements.data ?? [],
  };
});
