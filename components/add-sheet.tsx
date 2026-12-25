"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { createExpense, createInstallment, recordSettlement } from "@/app/actions";
import { SplitEditor } from "@/components/split-editor";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CYCLE_RE, firstCycleForPurchase, formatCycle, ordinal, todayISO } from "@/lib/cycle";
import { formatPeso, parsePeso, sliceInstallments } from "@/lib/money";
import { SETTLEMENT_METHODS, type BillingAccount, type Member, type SplitRule } from "@/lib/types";
import { cn } from "@/lib/utils";

export type AddSheetTab = "expense" | "installment" | "settle";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: AddSheetTab;
  cycle: string;
  viewer: Member;
  members: Member[];
  accounts: BillingAccount[];
};

const expenseFormSchema = z.object({
  title: z.string().trim().min(1, "Add a title.").max(80),
  amount: z.string().refine((v) => {
    const c = parsePeso(v);
    return c !== null && c > 0;
  }, "Enter an amount above ₱0.00."),
  paid_by_member_id: z.string().min(1),
  category: z.enum(["one_off", "recurring"]),
  expense_date: z.string().min(10),
  due_date: z.string().optional(),
  notes: z.string().max(280).optional(),
});

const installmentFormSchema = z.object({
  title: z.string().trim().min(1, "Add the item or order name.").max(80),
  amount_mode: z.enum(["total", "monthly"]),
  amount: z.string().refine((v) => {
    const c = parsePeso(v);
    return c !== null && c > 0;
  }, "Enter an amount above ₱0.00."),
  fee: z
    .string()
    .optional()
    .refine((v) => !v || v.trim() === "" || (parsePeso(v) !== null && (parsePeso(v) ?? -1) >= 0), "Invalid fee."),
  term_months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  first_cycle_month: z.string().regex(CYCLE_RE, "Use YYYY-MM."),
  paid_by_member_id: z.string().min(1),
  billing_account_id: z.string(),
});

const settleFormSchema = z
  .object({
    from_member_id: z.string().min(1),
    to_member_id: z.string().min(1),
    amount: z.string().refine((v) => {
      const c = parsePeso(v);
      return c !== null && c > 0;
    }, "Enter an amount above ₱0.00."),
    method: z.enum(["GCash", "Maya", "Bank Transfer", "Cash"]),
    note: z.string().max(280).optional(),
  })
  .refine((v) => v.from_member_id !== v.to_member_id, {
    message: "Pick two different people.",
    path: ["to_member_id"],
  });

const TERMS = [1, 3, 6, 12] as const;

export function AddSheet({ open, onOpenChange, defaultTab = "expense", cycle, viewer, members, accounts }: Props) {
  const [tab, setTab] = useState<AddSheetTab>(defaultTab);
  const [pending, startTransition] = useTransition();

  const owner = useMemo(() => members.find((m) => m.role === "owner") ?? viewer, [members, viewer]);
  const spayAccount = useMemo(
    () => accounts.find((a) => /spay/i.test(a.name)) ?? accounts.find((a) => a.due_day !== null) ?? accounts[0] ?? null,
    [accounts],
  );

  const [expenseSplit, setExpenseSplit] = useState<SplitRule>(() => ({
    mode: "equal",
    shares: members.map((m) => ({ member_id: m.id })),
  }));

  const [installmentSplit, setInstallmentSplit] = useState<SplitRule>(() => {
    const other = members.find((m) => m.id !== owner.id) ?? members[0];
    return { mode: "full", shares: other ? [{ member_id: other.id }] : [] };
  });

  const expenseForm = useForm<z.infer<typeof expenseFormSchema>>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: {
      title: "",
      amount: "",
      paid_by_member_id: viewer.id,
      category: "one_off",
      expense_date: todayISO(),
      due_date: "",
      notes: "",
    },
  });

  const installmentForm = useForm<z.infer<typeof installmentFormSchema>>({
    resolver: zodResolver(installmentFormSchema),
    defaultValues: {
      title: "",
      amount_mode: "total",
      amount: "",
      fee: "",
      term_months: 3,
      first_cycle_month: firstCycleForPurchase(spayAccount?.cutoff_day ?? 5),
      paid_by_member_id: owner.id,
      billing_account_id: spayAccount?.id ?? "",
    },
  });

  const settleForm = useForm<z.infer<typeof settleFormSchema>>({
    resolver: zodResolver(settleFormSchema),
    defaultValues: {
      from_member_id: members.find((m) => m.id !== owner.id)?.id ?? viewer.id,
      to_member_id: owner.id,
      amount: "",
      method: "GCash",
      note: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    setTab(defaultTab);
    expenseForm.reset({
      title: "",
      amount: "",
      paid_by_member_id: viewer.id,
      category: "one_off",
      expense_date: todayISO(),
      due_date: "",
      notes: "",
    });
    setExpenseSplit({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });
    installmentForm.reset({
      title: "",
      amount_mode: "total",
      amount: "",
      fee: "",
      term_months: 3,
      first_cycle_month: firstCycleForPurchase(spayAccount?.cutoff_day ?? 5),
      paid_by_member_id: owner.id,
      billing_account_id: spayAccount?.id ?? "",
    });
    const other = members.find((m) => m.id !== owner.id) ?? members[0];
    setInstallmentSplit({ mode: "full", shares: other ? [{ member_id: other.id }] : [] });
    settleForm.reset({
      from_member_id: other?.id ?? viewer.id,
      to_member_id: owner.id,
      amount: "",
      method: "GCash",
      note: "",
    });
  }, [open, defaultTab, viewer.id, owner.id, members, spayAccount, expenseForm, installmentForm, settleForm]);

  const expAmountRaw = useWatch({ control: expenseForm.control, name: "amount" });
  const expTotalCentavos = parsePeso(expAmountRaw ?? "") ?? 0;

  const instMode = useWatch({ control: installmentForm.control, name: "amount_mode" });
  const instAmountRaw = useWatch({ control: installmentForm.control, name: "amount" });
  const instFeeRaw = useWatch({ control: installmentForm.control, name: "fee" });
  const instTerm = useWatch({ control: installmentForm.control, name: "term_months" });
  const instAccountId = useWatch({ control: installmentForm.control, name: "billing_account_id" });

  const instPreview = useMemo(() => {
    const base = parsePeso(instAmountRaw ?? "") ?? 0;
    const fee = parsePeso(instFeeRaw ?? "") ?? 0;
    const principal = instMode === "monthly" ? base * instTerm : base;
    const total = principal + fee;
    if (total <= 0) return null;
    const slices = sliceInstallments(total, instTerm);
    return { total, first: slices[0], rest: slices[slices.length - 1], differs: slices[0] !== slices[slices.length - 1] };
  }, [instAmountRaw, instFeeRaw, instMode, instTerm]);

  const selectedAccount = accounts.find((a) => a.id === instAccountId);

  const settleMethod = useWatch({ control: settleForm.control, name: "method" });

  const submitExpense = expenseForm.handleSubmit((values) => {
    const total = parsePeso(values.amount);
    if (!total || total <= 0) return;
    startTransition(async () => {
      const res = await createExpense({
        title: values.title,
        total_centavos: total,
        paid_by_member_id: values.paid_by_member_id,
        cycle_month: cycle,
        expense_date: values.expense_date,
        due_date: values.due_date || null,
        category: values.category,
        split: expenseSplit,
        notes: values.notes?.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Added ${values.title}`);
      onOpenChange(false);
    });
  });

  const submitInstallment = installmentForm.handleSubmit((values) => {
    const amount = parsePeso(values.amount);
    const fee = values.fee?.trim() ? parsePeso(values.fee) ?? 0 : 0;
    if (!amount || amount <= 0) return;
    startTransition(async () => {
      const res = await createInstallment({
        title: values.title,
        amount_mode: values.amount_mode,
        amount_centavos: amount,
        fee_centavos: fee,
        term_months: values.term_months,
        first_cycle_month: values.first_cycle_month,
        paid_by_member_id: values.paid_by_member_id,
        billing_account_id: values.billing_account_id || null,
        split: installmentSplit,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Created ${values.term_months}-month plan for ${values.title}`);
      onOpenChange(false);
    });
  });

  const submitSettle = settleForm.handleSubmit((values) => {
    const amount = parsePeso(values.amount);
    if (!amount || amount <= 0) return;
    startTransition(async () => {
      const res = await recordSettlement({
        from_member_id: values.from_member_id,
        to_member_id: values.to_member_id,
        amount_centavos: amount,
        cycle_month: cycle,
        method: values.method,
        note: values.note?.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Recorded ${formatPeso(amount)} via ${values.method}`);
      onOpenChange(false);
    });
  });

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
          <DrawerHeader className="px-0 pb-3">
            <DrawerTitle>Add entry</DrawerTitle>
            <DrawerDescription>For {formatCycle(cycle)} household ledger.</DrawerDescription>
          </DrawerHeader>

          <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
            {(
              [
                ["expense", "Expense"],
                ["installment", "Installment"],
                ["settle", "Settle"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "h-10 rounded-lg text-sm font-medium transition-colors",
                  tab === id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "expense" && (
            <form onSubmit={submitExpense} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="exp-title">What for?</Label>
                <Input id="exp-title" placeholder="e.g. Groceries, Meralco, GrabFood" className="h-11" {...expenseForm.register("title")} />
                {expenseForm.formState.errors.title && (
                  <p className="text-xs text-negative">{expenseForm.formState.errors.title.message}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-amount">Amount</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
                    <Input
                      id="exp-amount"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      className="h-11 pl-7 font-semibold tabular-nums"
                      {...expenseForm.register("amount")}
                    />
                  </div>
                  {expenseForm.formState.errors.amount && (
                    <p className="text-xs text-negative">{expenseForm.formState.errors.amount.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="exp-payer">Paid by</Label>
                  <select
                    id="exp-payer"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...expenseForm.register("paid_by_member_id")}
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-category">Type</Label>
                  <select
                    id="exp-category"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...expenseForm.register("category")}
                  >
                    <option value="one_off">One-off</option>
                    <option value="recurring">Monthly bill</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="exp-due">Due date (optional)</Label>
                  <Input id="exp-due" type="date" className="h-11" {...expenseForm.register("due_date")} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Split</Label>
                <SplitEditor members={members} totalCentavos={expTotalCentavos} value={expenseSplit} onChange={setExpenseSplit} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-notes">Note (optional)</Label>
                <Input id="exp-notes" placeholder="Optional note" className="h-11" {...expenseForm.register("notes")} />
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Saving…" : "Add expense"}
              </Button>
            </form>
          )}

          {tab === "installment" && (
            <form onSubmit={submitInstallment} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="inst-title">Item or order name</Label>
                <Input id="inst-title" placeholder="e.g. Electric fan, Shopee order" className="h-11" {...installmentForm.register("title")} />
                {installmentForm.formState.errors.title && (
                  <p className="text-xs text-negative">{installmentForm.formState.errors.title.message}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="inst-amount">{instMode === "total" ? "Total price" : "Monthly"}</Label>
                    <button
                      type="button"
                      onClick={() => installmentForm.setValue("amount_mode", instMode === "total" ? "monthly" : "total")}
                      className="text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      Use {instMode === "total" ? "monthly" : "total"}
                    </button>
                  </div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
                    <Input
                      id="inst-amount"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      className="h-11 pl-7 font-semibold tabular-nums"
                      {...installmentForm.register("amount")}
                    />
                  </div>
                  {installmentForm.formState.errors.amount && (
                    <p className="text-xs text-negative">{installmentForm.formState.errors.amount.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inst-fee">Interest / fee</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
                    <Input
                      id="inst-fee"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      className="h-11 pl-7 tabular-nums"
                      {...installmentForm.register("fee")}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Installment term</Label>
                <div className="grid grid-cols-4 gap-2">
                  {TERMS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => installmentForm.setValue("term_months", t)}
                      className={cn(
                        "h-11 rounded-xl border text-sm font-medium tabular-nums transition-colors",
                        instTerm === t
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t} mo
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="inst-cycle">First billing cycle</Label>
                  <Input id="inst-cycle" type="month" className="h-11 tabular-nums" {...installmentForm.register("first_cycle_month")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inst-payer">Paid by</Label>
                  <select
                    id="inst-payer"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...installmentForm.register("paid_by_member_id")}
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {accounts.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="inst-account">Billing account</Label>
                  <select
                    id="inst-account"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...installmentForm.register("billing_account_id")}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.due_day ? ` (due ${ordinal(a.due_day)})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Split assignment</Label>
                <SplitEditor
                  members={members}
                  totalCentavos={instPreview?.first ?? 0}
                  value={installmentSplit}
                  onChange={setInstallmentSplit}
                />
              </div>

              {instPreview && (
                <div className="rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                  <div className="flex items-center justify-between text-foreground">
                    <span>Monthly slice</span>
                    <span className="font-semibold tabular-nums">{formatPeso(instPreview.rest)}/mo</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between">
                    <span>Total across {instTerm} mo</span>
                    <span className="tabular-nums">{formatPeso(instPreview.total)}</span>
                  </div>
                  {instPreview.differs && (
                    <p className="mt-1 text-[11px]">First slice is {formatPeso(instPreview.first)} to keep the total exact.</p>
                  )}
                  {selectedAccount?.due_day && (
                    <p className="mt-1 text-[11px]">Due on the {ordinal(selectedAccount.due_day)} of each billing month.</p>
                  )}
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Creating plan…" : "Save installment"}
              </Button>
            </form>
          )}

          {tab === "settle" && (
            <form onSubmit={submitSettle} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="add-settle-from">From</Label>
                  <select
                    id="add-settle-from"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...settleForm.register("from_member_id")}
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="add-settle-to">To</Label>
                  <select
                    id="add-settle-to"
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                    {...settleForm.register("to_member_id")}
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {settleForm.formState.errors.to_member_id && (
                <p className="text-xs text-negative">{settleForm.formState.errors.to_member_id.message}</p>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="add-settle-amount">Amount</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base text-muted-foreground">₱</span>
                  <Input
                    id="add-settle-amount"
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    className="h-12 pl-8 text-lg font-semibold tabular-nums"
                    {...settleForm.register("amount")}
                  />
                </div>
                {settleForm.formState.errors.amount && (
                  <p className="text-xs text-negative">{settleForm.formState.errors.amount.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Method</Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SETTLEMENT_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => settleForm.setValue("method", m)}
                      className={cn(
                        "h-11 rounded-xl border px-3 text-sm font-medium transition-colors",
                        settleMethod === m
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="add-settle-note">Note (optional)</Label>
                <Input id="add-settle-note" placeholder="e.g. GCash transfer" className="h-11" {...settleForm.register("note")} />
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Saving…" : "Record settlement"}
              </Button>
            </form>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
