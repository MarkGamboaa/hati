"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/data";
import { addMonths, dateInCycle, todayISO } from "@/lib/cycle";
import { sliceInstallments } from "@/lib/money";
import { resolveSplits, SplitError } from "@/lib/split";
import type { BillingAccount, Expense, Member, RecurringTemplate, SplitRule } from "@/lib/types";
import {
  amountInput,
  billingAccountInput,
  cycleInput,
  expenseInput,
  idInput,
  installmentInput,
  inviteInput,
  settlementInput,
  templateInput,
  type ExpenseInput,
  type InstallmentInput,
  type SettlementInput,
  type TemplateInput,
} from "@/lib/validation";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

function fail(error: unknown): { ok: false; error: string } {
  unstable_rethrow(error); // let redirect()/notFound() from the auth layer through
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Check the form and try again." };
  if (error instanceof SplitError) return { ok: false, error: error.message };
  if (error instanceof Error) {
    // Supabase/Postgres messages from our RPCs are written for people; RLS ones are not.
    if (/row-level security|permission denied/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to change this." };
    }
    return { ok: false, error: error.message };
  }
  return { ok: false, error: "Something went wrong. Try again." };
}

function done<T>(data?: T): ActionResult<T> {
  revalidatePath("/", "layout");
  return { ok: true, data };
}

async function context() {
  const viewer = await getViewer();
  const { supabase, member } = viewer;
  const { data: members, error } = await supabase
    .from("members")
    .select("*")
    .eq("household_id", member.household_id)
    .order("sort_order")
    .order("created_at")
    .overrideTypes<Member[], { merge: false }>();
  if (error) throw new Error(error.message);
  const list = members ?? [];
  return { ...viewer, members: list, memberIds: list.map((m) => m.id) };
}

async function requireOwner() {
  const ctx = await context();
  if (ctx.member.role !== "owner") throw new Error("Only the household owner can change this.");
  return ctx;
}

function assertMember(memberIds: string[], ...ids: string[]) {
  for (const id of ids) if (!memberIds.includes(id)) throw new Error("That person isn't in this household.");
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export async function createExpense(raw: ExpenseInput): Promise<ActionResult> {
  try {
    const input = expenseInput.parse(raw);
    const { supabase, member, memberIds } = await context();
    assertMember(memberIds, input.paid_by_member_id, ...input.split.shares.map((s) => s.member_id));
    const splits = resolveSplits(input.total_centavos, input.split, memberIds);

    const { error } = await supabase.rpc("insert_expenses", {
      p_items: [
        {
          expense: {
            household_id: member.household_id,
            title: input.title,
            total_centavos: input.total_centavos,
            paid_by_member_id: input.paid_by_member_id,
            expense_date: input.expense_date,
            cycle_month: input.cycle_month,
            due_date: input.due_date ?? null,
            category: input.category,
            status: "unpaid",
            notes: input.notes || null,
          },
          splits,
        },
      ],
    });
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function createInstallment(raw: InstallmentInput): Promise<ActionResult> {
  try {
    const input = installmentInput.parse(raw);
    const { supabase, member, memberIds } = await context();
    assertMember(memberIds, input.paid_by_member_id, ...input.split.shares.map((s) => s.member_id));

    const principal = input.amount_mode === "monthly" ? input.amount_centavos * input.term_months : input.amount_centavos;
    const total = principal + input.fee_centavos;
    if (!Number.isSafeInteger(total)) throw new Error("That amount is too large.");
    // Validate the split once up front so we fail before writing anything.
    resolveSplits(total, input.split, memberIds);

    let account: BillingAccount | null = null;
    if (input.billing_account_id) {
      const { data } = await supabase
        .from("billing_accounts")
        .select("*")
        .eq("id", input.billing_account_id)
        .eq("household_id", member.household_id)
        .maybeSingle<BillingAccount>();
      if (!data) throw new Error("That billing account no longer exists.");
      account = data;
    }

    const { data: plan, error: planError } = await supabase
      .from("installment_plans")
      .insert({
        household_id: member.household_id,
        title: input.title,
        principal_centavos: principal,
        fee_centavos: input.fee_centavos,
        term_months: input.term_months,
        first_cycle_month: input.first_cycle_month,
        paid_by_member_id: input.paid_by_member_id,
        billing_account_id: account?.id ?? null,
        split_json: input.split,
        created_by_member_id: member.id,
      })
      .select("id")
      .single<{ id: string }>();
    if (planError || !plan) throw new Error(planError?.message ?? "Couldn't save the plan.");

    const slices = sliceInstallments(total, input.term_months);
    const items = slices.map((amount, i) => {
      const cycle = addMonths(input.first_cycle_month, i);
      return {
        expense: {
          household_id: member.household_id,
          title: input.title,
          total_centavos: amount,
          paid_by_member_id: input.paid_by_member_id,
          billing_account_id: account?.id ?? null,
          expense_date: todayISO(),
          cycle_month: cycle,
          due_date: account?.due_day ? dateInCycle(cycle, account.due_day) : null,
          category: "installment",
          installment_group_id: plan.id,
          installment_no: i + 1,
          installment_total: input.term_months,
          status: "unpaid",
        },
        splits: resolveSplits(amount, input.split, memberIds),
      };
    });

    const { error } = await supabase.rpc("insert_expenses", { p_items: items });
    if (error) {
      await supabase.from("installment_plans").delete().eq("id", plan.id);
      throw new Error(error.message);
    }
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function generateMonthBills(rawCycle: string): Promise<ActionResult<{ created: number }>> {
  try {
    const cycle = cycleInput.parse(rawCycle);
    const { supabase, member, memberIds } = await context();
    const hid = member.household_id;

    const [{ data: templates, error: tErr }, { data: existing, error: eErr }] = await Promise.all([
      supabase
        .from("recurring_templates")
        .select("*")
        .eq("household_id", hid)
        .eq("is_active", true)
        .overrideTypes<RecurringTemplate[], { merge: false }>(),
      supabase.from("expenses").select("template_id").eq("household_id", hid).eq("cycle_month", cycle).not("template_id", "is", null),
    ]);
    if (tErr) throw new Error(tErr.message);
    if (eErr) throw new Error(eErr.message);

    const have = new Set((existing ?? []).map((r: { template_id: string }) => r.template_id));
    const missing = (templates ?? []).filter((t) => !have.has(t.id));
    if (missing.length === 0) return done({ created: 0 });

    const items = missing.map((t) => {
      const amount = t.default_amount_centavos ?? 0;
      const hasAmount = amount > 0;
      return {
        expense: {
          household_id: hid,
          title: t.title,
          total_centavos: amount,
          paid_by_member_id: t.default_payer_id,
          expense_date: dateInCycle(cycle, t.billing_day),
          cycle_month: cycle,
          due_date: dateInCycle(cycle, t.billing_day),
          category: "recurring",
          template_id: t.id,
          status: hasAmount ? "unpaid" : "draft",
        },
        splits: hasAmount ? resolveSplits(amount, t.default_splits_json, memberIds) : [],
      };
    });

    const { error } = await supabase.rpc("insert_expenses", { p_items: items });
    if (error) throw new Error(error.message);
    return done({ created: items.length });
  } catch (e) {
    return fail(e);
  }
}

/** Set the real amount on a draft (or recurring) bill and re-split it with its rule. */
export async function setExpenseAmount(rawId: string, rawTotal: number): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const total = amountInput.parse(rawTotal);
    const { supabase, memberIds } = await context();

    const { data: expense } = await supabase
      .from("expenses")
      .select("*, expense_splits(member_id, owed_centavos)")
      .eq("id", id)
      .maybeSingle<Expense>();
    if (!expense) throw new Error("That bill no longer exists.");
    if (expense.category === "installment") throw new Error("Installment slices can't be edited one by one.");

    let rule: SplitRule = { mode: "equal", shares: [] };
    if (expense.template_id) {
      const { data: t } = await supabase
        .from("recurring_templates")
        .select("default_splits_json")
        .eq("id", expense.template_id)
        .maybeSingle<Pick<RecurringTemplate, "default_splits_json">>();
      if (t) rule = t.default_splits_json;
    } else if (expense.expense_splits.length > 0 && expense.total_centavos > 0) {
      // Keep the existing proportions for one-off bills.
      rule = {
        mode: "percent",
        shares: proportionalBps(expense.expense_splits.map((s) => ({ member_id: s.member_id, owed: s.owed_centavos })), expense.total_centavos),
      };
    }

    const splits = resolveSplits(total, rule, memberIds);
    const { error } = await supabase.rpc("update_expense_amount", { p_expense_id: id, p_total: total, p_splits: splits });
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

function proportionalBps(rows: { member_id: string; owed: number }[], total: number) {
  const raw = rows.map((r) => ({ member_id: r.member_id, value: Math.floor((r.owed * 10000) / total) }));
  let left = 10000 - raw.reduce((a, r) => a + r.value, 0);
  for (const r of raw) {
    if (left <= 0) break;
    r.value += 1;
    left -= 1;
  }
  return raw;
}

export async function setExpenseStatus(rawId: string, status: "paid" | "unpaid"): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const next = z.enum(["paid", "unpaid"]).parse(status);
    const { supabase } = await context();
    const { data, error } = await supabase.from("expenses").update({ status: next }).eq("id", id).neq("status", "draft").select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("You can only change bills you added or paid.");
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteExpense(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase } = await context();
    const { data, error } = await supabase.from("expenses").delete().eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("Only the owner or whoever added this can delete it.");
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteInstallmentPlan(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase } = await context();
    const { data, error } = await supabase.from("installment_plans").delete().eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("Only the owner or whoever added this plan can delete it.");
    return done();
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------------
// Settlements
// ---------------------------------------------------------------------------

export async function recordSettlement(raw: SettlementInput): Promise<ActionResult> {
  try {
    const input = settlementInput.parse(raw);
    const { supabase, member, memberIds } = await context();
    assertMember(memberIds, input.from_member_id, input.to_member_id);
    if (member.role !== "owner" && ![input.from_member_id, input.to_member_id].includes(member.id)) {
      throw new Error("You can only log payments you sent or received.");
    }
    const { error } = await supabase.from("settlements").insert({
      household_id: member.household_id,
      from_member_id: input.from_member_id,
      to_member_id: input.to_member_id,
      amount_centavos: input.amount_centavos,
      cycle_month: input.cycle_month,
      method: input.method,
      note: input.note || null,
      created_by_member_id: member.id,
    });
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSettlement(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase } = await context();
    const { data, error } = await supabase.from("settlements").delete().eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("Only the owner or whoever logged this payment can remove it.");
    return done();
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------------
// Settings (owner)
// ---------------------------------------------------------------------------

export async function inviteMember(raw: { email: string; display_name: string; role: "owner" | "member" }): Promise<ActionResult> {
  try {
    const input = inviteInput.parse(raw);
    const { supabase, member } = await requireOwner();
    const { error } = await supabase.from("allowed_emails").insert({ ...input, household_id: member.household_id });
    if (error) throw new Error(error.code === "23505" ? "That email is already invited." : error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function removeInvite(email: string): Promise<ActionResult> {
  try {
    const clean = z.email().parse(email.trim().toLowerCase());
    const { supabase, member } = await requireOwner();
    if (clean === member.email) throw new Error("You can't remove your own access.");
    const { error } = await supabase.from("allowed_emails").delete().eq("email", clean).eq("household_id", member.household_id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function renameMember(rawId: string, name: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const display_name = z.string().trim().min(1, "Add a name.").max(40).parse(name);
    const { supabase, member } = await context();
    if (member.role !== "owner" && member.id !== id) throw new Error("You can only rename yourself.");
    const { error } = await supabase.from("members").update({ display_name }).eq("id", id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function renameHousehold(name: string): Promise<ActionResult> {
  try {
    const clean = z.string().trim().min(1, "Add a name.").max(40).parse(name);
    const { supabase, member } = await requireOwner();
    const { error } = await supabase.from("households").update({ name: clean }).eq("id", member.household_id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function updateBillingAccount(raw: { id: string; cutoff_day: number; due_day: number }): Promise<ActionResult> {
  try {
    const input = billingAccountInput.parse(raw);
    const { supabase, member } = await requireOwner();
    const { error } = await supabase
      .from("billing_accounts")
      .update({ cutoff_day: input.cutoff_day, due_day: input.due_day })
      .eq("id", input.id)
      .eq("household_id", member.household_id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function saveTemplate(raw: TemplateInput): Promise<ActionResult> {
  try {
    const input = templateInput.parse(raw);
    const { supabase, member, memberIds } = await requireOwner();
    assertMember(memberIds, input.default_payer_id, ...input.split.shares.map((s) => s.member_id));
    // Validate the rule against a sample amount (exact splits need the real total).
    if (input.split.mode !== "exact") resolveSplits(10000, input.split, memberIds);
    else if (input.default_amount_centavos) resolveSplits(input.default_amount_centavos, input.split, memberIds);
    else throw new Error("Exact splits need a default amount.");

    const row = {
      household_id: member.household_id,
      title: input.title,
      default_payer_id: input.default_payer_id,
      billing_day: input.billing_day,
      default_amount_centavos: input.default_amount_centavos || null,
      default_splits_json: input.split,
      is_active: input.is_active,
    };
    const { error } = input.id
      ? await supabase.from("recurring_templates").update(row).eq("id", input.id).eq("household_id", member.household_id)
      : await supabase.from("recurring_templates").insert(row);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTemplate(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase, member } = await requireOwner();
    const { error } = await supabase.from("recurring_templates").delete().eq("id", id).eq("household_id", member.household_id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}
