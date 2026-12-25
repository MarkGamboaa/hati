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

  const { data: member, error } = await supabase.from("members").select("*").eq("auth_user_id", userId).maybeSingle<Member>();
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
    supabase.from("members").select("*").eq("household_id", hid).order("sort_order").order("created_at").overrideTypes<Member[], { merge: false }>(),
    supabase.from("billing_accounts").select("*").eq("household_id", hid).order("name").overrideTypes<BillingAccount[], { merge: false }>(),
  ]);
  if (members.error) throw new Error(members.error.message);
  return {
    viewer: member,
    household: household.data ?? { id: hid, name: "Home" },
    members: members.data ?? [],
    accounts: accounts.data ?? [],
  };
});

const EXPENSE_SELECT = "*, expense_splits(member_id, owed_centavos)";

export const getCycleData = cache(async (cycle: string) => {
  const { supabase } = await getViewer();
  const base = await getHouseholdBase();
  const hid = base.viewer.household_id;
  const [expenses, settlements, templates] = await Promise.all([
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
      .select("*")
      .eq("household_id", hid)
      .eq("cycle_month", cycle)
      .order("settled_at", { ascending: false })
      .overrideTypes<Settlement[], { merge: false }>(),
    supabase.from("recurring_templates").select("*").eq("household_id", hid).order("title").overrideTypes<RecurringTemplate[], { merge: false }>(),
  ]);
  if (expenses.error) throw new Error(expenses.error.message);
  if (settlements.error) throw new Error(settlements.error.message);
  return {
    ...base,
    cycle,
    expenses: expenses.data ?? [],
    settlements: settlements.data ?? [],
    templates: templates.data ?? [],
  };
});

export const getInstallments = cache(async () => {
  const { supabase } = await getViewer();
  const base = await getHouseholdBase();
  const hid = base.viewer.household_id;
  const [plans, slices] = await Promise.all([
    supabase.from("installment_plans").select("*").eq("household_id", hid).order("created_at", { ascending: false }).overrideTypes<InstallmentPlan[], { merge: false }>(),
    supabase
      .from("expenses")
      .select(EXPENSE_SELECT)
      .eq("household_id", hid)
      .eq("category", "installment")
      .order("cycle_month")
      .overrideTypes<Expense[], { merge: false }>(),
  ]);
  if (plans.error) throw new Error(plans.error.message);
  if (slices.error) throw new Error(slices.error.message);
  return { ...base, plans: plans.data ?? [], slices: slices.data ?? [] };
});

export const getSettingsData = cache(async () => {
  const { supabase } = await getViewer();
  const base = await getHouseholdBase();
  const hid = base.viewer.household_id;
  const isOwner = base.viewer.role === "owner";
  const [templates, invites] = await Promise.all([
    supabase.from("recurring_templates").select("*").eq("household_id", hid).order("title").overrideTypes<RecurringTemplate[], { merge: false }>(),
    isOwner
      ? supabase.from("allowed_emails").select("*").eq("household_id", hid).order("created_at").overrideTypes<AllowedEmail[], { merge: false }>()
      : Promise.resolve({ data: [] as AllowedEmail[] }),
  ]);
  return { ...base, isOwner, templates: templates.data ?? [], invites: invites.data ?? [] };
});
