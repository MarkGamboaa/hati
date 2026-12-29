import { z } from "zod";
import { CYCLE_RE } from "./cycle";

/** Shared server-side validation for Server Action inputs (money is integer centavos). */

const id = z.uuid();
const cycle = z.string().regex(CYCLE_RE, "Use YYYY-MM.");
const isoDate = z.iso.date();
const centavos = z.number().int().safe();
const positiveCentavos = centavos.positive("Enter an amount above ₱0.00.");

export const splitRuleSchema = z.object({
  mode: z.enum(["equal", "exact", "percent", "full"]),
  shares: z.array(z.object({ member_id: id, value: z.number().int().nonnegative().optional() })).max(20),
  second_day: z.number().int().min(1).max(31).nullable().optional(),
});

export const expenseInput = z.object({
  title: z.string().trim().min(1, "Add a title.").max(80),
  total_centavos: positiveCentavos,
  paid_by_member_id: id,
  cycle_month: cycle,
  expense_date: isoDate,
  due_date: isoDate.nullable().optional(),
  category: z.enum(["one_off", "recurring"]),
  split: splitRuleSchema,
  notes: z.string().trim().max(280).optional(),
});
export type ExpenseInput = z.infer<typeof expenseInput>;

export const installmentInput = z.object({
  title: z.string().trim().min(1, "Add the item or order name.").max(80),
  amount_mode: z.enum(["total", "monthly"]),
  amount_centavos: positiveCentavos,
  fee_centavos: centavos.nonnegative().default(0),
  term_months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  already_paid: z.number().int().min(0).max(11).default(0),
  first_cycle_month: cycle,
  paid_by_member_id: id,
  billing_account_id: id.nullable(),
  split: splitRuleSchema,
});
export type InstallmentInput = z.input<typeof installmentInput>;

export const updateInstallmentInput = z.object({
  title: z.string().trim().min(1, "Add the item or order name.").max(80),
  principal_centavos: positiveCentavos,
  fee_centavos: centavos.nonnegative().default(0),
  paid_by_member_id: id,
  billing_account_id: id.nullable(),
  split: splitRuleSchema,
});
export type UpdateInstallmentInput = z.input<typeof updateInstallmentInput>;

export const settlementInput = z
  .object({
    from_member_id: id,
    to_member_id: id,
    amount_centavos: positiveCentavos,
    cycle_month: cycle,
    method: z.enum(["GCash", "Maya", "MariBank", "GoTyme", "Bank Transfer", "Cash"]),
    note: z.string().trim().max(280).optional(),
    expense_ids: z.array(id).optional(),
  })
  .refine((v) => v.from_member_id !== v.to_member_id, { message: "Pick two different people.", path: ["to_member_id"] });
export type SettlementInput = z.infer<typeof settlementInput>;

export const inviteInput = z.object({
  email: z.email("Enter a valid Google email.").transform((e) => e.trim().toLowerCase()),
  display_name: z.string().trim().min(1, "Add a name.").max(40),
  role: z.enum(["owner", "member"]),
});

export const billingAccountInput = z.object({
  id: id.optional(),
  name: z.string().trim().min(1, "Add an account name.").max(50),
  cutoff_day: z.number().int().min(1).max(31).nullable().optional(),
  due_day: z.number().int().min(1).max(31),
});

export const templateInput = z.object({
  id: id.optional(),
  title: z.string().trim().min(1, "Add a title.").max(60),
  default_payer_id: id,
  billing_day: z.number().int().min(1).max(31),
  default_amount_centavos: centavos.nonnegative().nullable(),
  split: splitRuleSchema,
  is_active: z.boolean().default(true),
});
export type TemplateInput = z.input<typeof templateInput>;

export const idInput = id;
export const cycleInput = cycle;
export const amountInput = positiveCentavos;
