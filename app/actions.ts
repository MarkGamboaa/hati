"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/data";
import { addMonths, dateInCycle, ordinal, todayISO } from "@/lib/cycle";
import { computeLedger } from "@/lib/netting";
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
  updateInstallmentInput,
  type ExpenseInput,
  type InstallmentInput,
  type SettlementInput,
  type TemplateInput,
  type UpdateInstallmentInput,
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
          status: i < input.already_paid ? "paid" : "unpaid",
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

function templateIncludesMember(t: RecurringTemplate, memberId: string): boolean {
  if (t.default_payer_id === memberId) return true;
  const shares = t.default_splits_json?.shares ?? [];
  if (shares.length === 0) return true;
  return shares.some((s) => s.member_id === memberId);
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
      supabase
        .from("expenses")
        .select("template_id, due_date")
        .eq("household_id", hid)
        .eq("cycle_month", cycle)
        .not("template_id", "is", null),
    ]);
    if (tErr) throw new Error(tErr.message);
    if (eErr) throw new Error(eErr.message);

    const have = new Set(
      (existing ?? []).map((r: { template_id: string; due_date: string | null }) => `${r.template_id}|${r.due_date ?? ""}`),
    );
    const items = (templates ?? [])
      .filter((t) => templateIncludesMember(t, member.id))
      .flatMap((t) => {
        const secondDay = t.default_splits_json?.second_day ?? null;
        const days = secondDay && secondDay !== t.billing_day ? [t.billing_day, secondDay] : [t.billing_day];
        const amount = t.default_amount_centavos ?? 0;
        const hasAmount = amount > 0;
        return days
          .map((day) => {
            const due = dateInCycle(cycle, day);
            const dedupeKey = `${t.id}|${due}`;
            if (have.has(dedupeKey)) return null;
            have.add(dedupeKey);
            return {
              expense: {
                household_id: hid,
                title: days.length > 1 ? `${t.title} (${ordinal(day)})` : t.title,
                total_centavos: amount,
                paid_by_member_id: t.default_payer_id,
                expense_date: due,
                cycle_month: cycle,
                due_date: due,
                category: "recurring",
                template_id: t.id,
                status: hasAmount ? "unpaid" : "draft",
              },
              splits: hasAmount ? resolveSplits(amount, t.default_splits_json, memberIds) : [],
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
      });

    if (items.length === 0) return done({ created: 0 });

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

export async function setExpensesStatusBatch(
  rawIds: string[],
  status: "paid" | "unpaid",
): Promise<ActionResult<{ updated: number }>> {
  try {
    const ids = z.array(idInput).min(1).max(200).parse(rawIds);
    const next = z.enum(["paid", "unpaid"]).parse(status);
    const { supabase } = await context();
    const { data, error } = await supabase
      .from("expenses")
      .update({ status: next })
      .in("id", ids)
      .neq("status", "draft")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("You can only change expenses you added or paid.");
    return done({ updated: data.length });
  } catch (e) {
    return fail(e);
  }
}

export async function updateExpense(rawId: string, raw: ExpenseInput): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const input = expenseInput.parse(raw);
    const { supabase, memberIds } = await context();
    assertMember(memberIds, input.paid_by_member_id, ...input.split.shares.map((s) => s.member_id));
    const splits = resolveSplits(input.total_centavos, input.split, memberIds);

    // Update amount & splits first while the caller still passes exp_update RLS
    // (in case a non-creator payer is reassigning paid_by_member_id to someone else).
    const { error } = await supabase.rpc("update_expense_amount", {
      p_expense_id: id,
      p_total: input.total_centavos,
      p_splits: splits,
    });
    if (error) throw new Error(error.message);

    const { data, error: metaErr } = await supabase
      .from("expenses")
      .update({
        title: input.title,
        paid_by_member_id: input.paid_by_member_id,
        category: input.category,
        due_date: input.due_date ?? null,
        notes: input.notes || null,
      })
      .eq("id", id)
      .neq("category", "installment")
      .select("id");
    if (metaErr) throw new Error(metaErr.message);
    if (!data?.length) throw new Error("You can only edit bills you added or paid.");

    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function updateInstallmentPlan(rawPlanId: string, raw: UpdateInstallmentInput): Promise<ActionResult> {
  try {
    const planId = idInput.parse(rawPlanId);
    const input = updateInstallmentInput.parse(raw);
    const { supabase, member, memberIds } = await context();
    assertMember(memberIds, input.paid_by_member_id, ...input.split.shares.map((s) => s.member_id));

    const { data: plan, error: pErr } = await supabase
      .from("installment_plans")
      .select("*")
      .eq("id", planId)
      .eq("household_id", member.household_id)
      .maybeSingle<{ id: string; term_months: number; first_cycle_month: string; paid_by_member_id: string; created_by_member_id: string | null }>();
    if (pErr) throw new Error(pErr.message);
    if (!plan) throw new Error("Installment plan not found.");
    if (plan.paid_by_member_id !== member.id && plan.created_by_member_id !== member.id) {
      throw new Error("Only the payer or creator can edit this plan.");
    }

    const total = input.principal_centavos + input.fee_centavos;
    if (!Number.isSafeInteger(total)) throw new Error("That amount is too large.");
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

    const { error: upPlanErr } = await supabase
      .from("installment_plans")
      .update({
        title: input.title,
        principal_centavos: input.principal_centavos,
        fee_centavos: input.fee_centavos,
        paid_by_member_id: input.paid_by_member_id,
        billing_account_id: account?.id ?? null,
        split_json: input.split,
      })
      .eq("id", planId);
    if (upPlanErr) throw new Error(upPlanErr.message);

    const { data: slices, error: sErr } = await supabase
      .from("expenses")
      .select("id, installment_no, cycle_month")
      .eq("installment_group_id", planId)
      .order("installment_no");
    if (sErr) throw new Error(sErr.message);

    const newAmounts = sliceInstallments(total, plan.term_months);
    await Promise.all(
      ((slices ?? []) as { id: string; installment_no: number | null; cycle_month: string }[]).map(async (s) => {
        const idx = Math.max(0, (s.installment_no ?? 1) - 1);
        const sliceTotal = newAmounts[idx] ?? newAmounts[newAmounts.length - 1];
        const sliceSplits = resolveSplits(sliceTotal, input.split, memberIds);

        const { error: aErr } = await supabase.rpc("update_expense_amount", {
          p_expense_id: s.id,
          p_total: sliceTotal,
          p_splits: sliceSplits,
        });
        if (aErr) throw new Error(aErr.message);

        const { error: uErr } = await supabase
          .from("expenses")
          .update({
            title: input.title,
            paid_by_member_id: input.paid_by_member_id,
            billing_account_id: account?.id ?? null,
            due_date: account?.due_day ? dateInCycle(s.cycle_month, account.due_day) : null,
          })
          .eq("id", s.id);
        if (uErr) throw new Error(uErr.message);
      }),
    );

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

/** Mark the first `paidCount` slices of an installment plan as paid and the rest as unpaid. */
export async function setInstallmentPaidCount(rawPlanId: string, rawPaidCount: number): Promise<ActionResult> {
  try {
    const planId = idInput.parse(rawPlanId);
    const paidCount = z.number().int().min(0).max(12).parse(rawPaidCount);
    const { supabase } = await context();

    const { data: slices, error: fetchErr } = await supabase
      .from("expenses")
      .select("id, installment_no")
      .eq("installment_group_id", planId);
    if (fetchErr) throw new Error(fetchErr.message);
    if (!slices?.length) throw new Error("Installment plan not found.");

    const toPaid = slices.filter((s: { installment_no: number | null }) => (s.installment_no ?? 0) <= paidCount).map((s: { id: string }) => s.id);
    const toUnpaid = slices.filter((s: { installment_no: number | null }) => (s.installment_no ?? 0) > paidCount).map((s: { id: string }) => s.id);

    const updates: Promise<{ error: { message: string } | null }>[] = [];
    if (toPaid.length > 0) {
      updates.push(
        Promise.resolve(supabase.from("expenses").update({ status: "paid" }).in("id", toPaid)),
      );
    }
    if (toUnpaid.length > 0) {
      updates.push(
        Promise.resolve(supabase.from("expenses").update({ status: "unpaid" }).in("id", toUnpaid)),
      );
    }
    const results = await Promise.all(updates);
    for (const r of results) if (r.error) throw new Error(r.error.message);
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
    if (![input.from_member_id, input.to_member_id].includes(member.id)) {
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

    // If this settlement brings the pair to zero, automatically mark fully-settled bills in this cycle as paid.
    const [{ data: cycleExpenses }, { data: cycleSettlements }] = await Promise.all([
      supabase
        .from("expenses")
        .select("id, paid_by_member_id, status, expense_splits(member_id, owed_centavos)")
        .eq("household_id", member.household_id)
        .eq("cycle_month", input.cycle_month)
        .overrideTypes<Pick<Expense, "id" | "paid_by_member_id" | "status" | "expense_splits">[], { merge: false }>(),
      supabase
        .from("settlements")
        .select("from_member_id, to_member_id, amount_centavos")
        .eq("household_id", member.household_id)
        .eq("cycle_month", input.cycle_month),
    ]);

    if (cycleExpenses && cycleSettlements) {
      const ledger = computeLedger(cycleExpenses, cycleSettlements, memberIds);
      const involved = new Set([input.from_member_id, input.to_member_id]);
      const selectedIds = new Set(input.expense_ids ?? []);
      const selectedSharesTotal = cycleExpenses
        .filter((e) => selectedIds.has(e.id) && e.status !== "draft" && e.status !== "paid" && e.paid_by_member_id === input.to_member_id)
        .reduce(
          (sum, e) => sum + (e.expense_splits.find((s) => s.member_id === input.from_member_id)?.owed_centavos ?? 0),
          0,
        );
      const canAutoMarkSelected = selectedIds.size > 0 && selectedSharesTotal > 0 && input.amount_centavos >= selectedSharesTotal;

      const toMarkPaid = cycleExpenses
        .filter((e) => {
          if (e.status === "draft" || e.status === "paid") return false;
          if (!involved.has(e.paid_by_member_id)) return false;
          const otherDebtors = e.expense_splits
            .filter((s) => s.member_id !== e.paid_by_member_id && s.owed_centavos > 0)
            .map((s) => s.member_id);
          if (otherDebtors.length === 0) return false;
          // Only auto-mark explicitly selected bills if the payment amount actually covers their combined shares.
          if (canAutoMarkSelected && selectedIds.has(e.id) && otherDebtors.length === 1 && otherDebtors[0] === input.from_member_id) {
            return true;
          }
          // Otherwise, mark paid once every other person in the split has no remaining debt to the payer.
          return otherDebtors.every(
            (debtorId) => !ledger.debts.some((d) => d.from === debtorId && d.to === e.paid_by_member_id && d.amount > 0),
          );
        })
        .map((e) => e.id);

      if (toMarkPaid.length > 0) {
        await supabase.rpc("mark_expenses_settled", { p_ids: toMarkPaid });
      }
    }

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
    // Also remove an unused pending member profile if they never signed in or had bills.
    await supabase
      .from("members")
      .delete()
      .eq("household_id", member.household_id)
      .eq("email", clean)
      .is("auth_user_id", null);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function removeMember(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase, member } = await requireOwner();
    if (id === member.id) throw new Error("You can't remove yourself.");
    const { data: target } = await supabase
      .from("members")
      .select("id, email")
      .eq("id", id)
      .eq("household_id", member.household_id)
      .maybeSingle<{ id: string; email: string }>();
    if (!target) throw new Error("Member not found.");

    const { error } = await supabase.from("members").delete().eq("id", id).eq("household_id", member.household_id);
    if (error) {
      if (error.code === "23503") {
        throw new Error("Can't remove a member who still has bills, installments, or settlements.");
      }
      throw new Error(error.message);
    }
    await supabase.from("allowed_emails").delete().eq("email", target.email).eq("household_id", member.household_id);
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

export async function updateProfile(raw: { display_name: string; avatar_url: string | null }): Promise<ActionResult> {
  try {
    const input = z
      .object({
        display_name: z.string().trim().min(1, "Add a name.").max(40),
        avatar_url: z
          .string()
          .max(220_000, "Image is too large.")
          .refine(
            (v) => v.startsWith("https://") || /^data:image\/(jpeg|png|webp);base64,/.test(v),
            "Unsupported image format.",
          )
          .nullable(),
      })
      .parse(raw);

    const { supabase, member } = await context();
    const { error } = await supabase
      .from("members")
      .update({ display_name: input.display_name, avatar_url: input.avatar_url })
      .eq("id", member.id);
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

export async function saveBillingAccount(raw: {
  id?: string;
  name: string;
  cutoff_day?: number | null;
  due_day: number;
}): Promise<ActionResult<{ account?: BillingAccount }>> {
  try {
    const input = billingAccountInput.parse(raw);
    const { supabase, member } = await context();
    const cutoffDay = input.cutoff_day ?? null;
    const row = {
      household_id: member.household_id,
      owner_member_id: member.id,
      name: input.name,
      cutoff_day: cutoffDay,
      due_day: input.due_day,
    };
    const { data: savedAccount, error } = input.id
      ? await supabase
          .from("billing_accounts")
          .update({ name: input.name, cutoff_day: cutoffDay, due_day: input.due_day })
          .eq("id", input.id)
          .eq("household_id", member.household_id)
          .eq("owner_member_id", member.id)
          .select("*")
          .maybeSingle<BillingAccount>()
      : await supabase.from("billing_accounts").insert(row).select("*").maybeSingle<BillingAccount>();
    if (error) throw new Error(error.code === "23505" ? "An account with that name already exists." : error.message);
    if (!savedAccount) throw new Error("You can only edit billing accounts you created.");

    // Sync due_date on existing installment slices linked to this billing account.
    if (input.id) {
      const { data: linked } = await supabase
        .from("expenses")
        .select("id, cycle_month")
        .eq("billing_account_id", input.id)
        .eq("category", "installment");
      if (linked?.length) {
        await Promise.all(
          (linked as { id: string; cycle_month: string }[]).map((e) =>
            supabase
              .from("expenses")
              .update({ due_date: dateInCycle(e.cycle_month, input.due_day) })
              .eq("id", e.id),
          ),
        );
      }
    }

    return done({ account: savedAccount ?? undefined });
  } catch (e) {
    return fail(e);
  }
}

export async function deleteBillingAccount(rawId: string): Promise<ActionResult> {
  try {
    const id = idInput.parse(rawId);
    const { supabase, member } = await context();
    const { error } = await supabase
      .from("billing_accounts")
      .delete()
      .eq("id", id)
      .eq("household_id", member.household_id)
      .eq("owner_member_id", member.id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function saveTemplate(raw: TemplateInput): Promise<ActionResult> {
  try {
    const input = templateInput.parse(raw);
    const { supabase, member, memberIds } = await context();
    assertMember(memberIds, input.default_payer_id, ...input.split.shares.map((s) => s.member_id));
    // Validate the rule against a sample amount (exact splits need the real total).
    if (input.split.mode !== "exact") resolveSplits(10000, input.split, memberIds);
    else if (input.default_amount_centavos) resolveSplits(input.default_amount_centavos, input.split, memberIds);
    else throw new Error("Exact splits need a default amount.");

    const isParticipant =
      input.default_payer_id === member.id ||
      input.split.shares.length === 0 ||
      input.split.shares.some((s) => s.member_id === member.id);
    if (!isParticipant) {
      throw new Error("Include yourself as payer or in the split to manage this template.");
    }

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
    const { supabase, member } = await context();
    // Clean up any untouched draft rows generated from this template before deleting it.
    await supabase
      .from("expenses")
      .delete()
      .eq("template_id", id)
      .eq("household_id", member.household_id)
      .eq("status", "draft");
    const { error } = await supabase.from("recurring_templates").delete().eq("id", id).eq("household_id", member.household_id);
    if (error) throw new Error(error.message);
    return done();
  } catch (e) {
    return fail(e);
  }
}
