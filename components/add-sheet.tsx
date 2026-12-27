"use client";

import { useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { createExpense, createInstallment, recordSettlement } from "@/app/actions";
import { MethodPicker } from "@/components/method-picker";
import { SplitEditor } from "@/components/split-editor";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { PesoInput } from "@/components/ui/peso-input";
import { CYCLE_RE, firstCycleForPurchase, ordinal, todayISO } from "@/lib/cycle";
import { formatPeso, parsePeso, sliceInstallments } from "@/lib/money";
import { type BillingAccount, type Member, type SplitRule } from "@/lib/types";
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
  already_paid: z.number().int().min(0).max(11),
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
    method: z.enum(["GCash", "Maya", "MariBank", "Bank Transfer", "Cash"]),
    note: z.string().max(280).optional(),
  })
  .refine((v) => v.from_member_id !== v.to_member_id, {
    message: "Pick two different people.",
    path: ["to_member_id"],
  });

const TERMS = [1, 3, 6, 12] as const;

export function AddSheet({ open, onOpenChange, defaultTab = "expense", cycle, viewer, members, accounts }: Props) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        {open && (
          <AddSheetBody
            defaultTab={defaultTab}
            cycle={cycle}
            viewer={viewer}
            members={members}
            accounts={accounts}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DrawerContent>
    </Drawer>
  );
}

function AddSheetBody({
  defaultTab,
  cycle,
  viewer,
  members,
  accounts,
  onClose,
}: Omit<Props, "open" | "onOpenChange"> & { defaultTab: AddSheetTab; onClose: () => void }) {
  const [tab, setTab] = useState<AddSheetTab>(defaultTab);
  const [pending, startTransition] = useTransition();

  const owner = useMemo(() => members.find((m) => m.role === "owner") ?? viewer, [members, viewer]);
  const myAccounts = useMemo(() => {
    const owned = accounts.filter((a) => !a.owner_member_id || a.owner_member_id === viewer.id);
    return owned.length > 0 ? owned : accounts;
  }, [accounts, viewer.id]);
  const spayAccount = useMemo(
    () => myAccounts.find((a) => /spay/i.test(a.name)) ?? myAccounts.find((a) => a.due_day !== null) ?? myAccounts[0] ?? null,
    [myAccounts],
  );
  const defaultOther = useMemo(() => members.find((m) => m.id !== owner.id) ?? members[0], [members, owner.id]);

  const [expenseSplit, setExpenseSplit] = useState<SplitRule>(() => ({
    mode: "equal",
    shares: members.map((m) => ({ member_id: m.id })),
  }));

  const [installmentSplit, setInstallmentSplit] = useState<SplitRule>(() => ({
    mode: "full",
    shares: defaultOther ? [{ member_id: defaultOther.id }] : [],
  }));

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
      already_paid: 0,
      first_cycle_month: firstCycleForPurchase(spayAccount?.cutoff_day ?? null),
      paid_by_member_id: viewer.id,
      billing_account_id: spayAccount?.id ?? "",
    },
  });

  const otherMembers = useMemo(() => members.filter((m) => m.id !== viewer.id), [members, viewer.id]);
  const [settleDirection, setSettleDirection] = useState<"paid" | "received">("paid");
  const [settleCounterparty, setSettleCounterparty] = useState<string>(() => otherMembers[0]?.id ?? "");

  const settleForm = useForm<z.infer<typeof settleFormSchema>>({
    resolver: zodResolver(settleFormSchema),
    defaultValues: {
      from_member_id: viewer.id,
      to_member_id: otherMembers[0]?.id ?? viewer.id,
      amount: "",
      method: "GCash",
      note: "",
    },
  });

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
      onClose();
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
        already_paid: Math.min(values.already_paid, values.term_months - 1),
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
      onClose();
    });
  });

  const submitSettle = settleForm.handleSubmit((values) => {
    const amount = parsePeso(values.amount);
    if (!amount || amount <= 0 || !settleCounterparty) return;
    const fromId = settleDirection === "paid" ? viewer.id : settleCounterparty;
    const toId = settleDirection === "paid" ? settleCounterparty : viewer.id;
    startTransition(async () => {
      const res = await recordSettlement({
        from_member_id: fromId,
        to_member_id: toId,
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
      onClose();
    });
  });

  return (
    <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
          <DrawerHeader className="px-0 pb-3">
            <DrawerTitle>New</DrawerTitle>
            <DrawerDescription className="sr-only">
              Add a new shared expense, installment plan, or settlement payment.
            </DrawerDescription>
          </DrawerHeader>

          <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Entry type">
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
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "h-10 rounded-lg text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                <Input
                  id="exp-title"
                  placeholder="e.g. Groceries, Meralco, GrabFood"
                  className="h-11"
                  aria-invalid={!!expenseForm.formState.errors.title}
                  aria-describedby={expenseForm.formState.errors.title ? "exp-title-error" : undefined}
                  {...expenseForm.register("title")}
                />
                {expenseForm.formState.errors.title && (
                  <p id="exp-title-error" role="alert" className="text-xs text-negative">
                    {expenseForm.formState.errors.title.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-amount">Amount</Label>
                  <PesoInput
                    id="exp-amount"
                    placeholder="0.00"
                    className="font-semibold"
                    aria-invalid={!!expenseForm.formState.errors.amount}
                    aria-describedby={expenseForm.formState.errors.amount ? "exp-amount-error" : undefined}
                    {...expenseForm.register("amount")}
                  />
                  {expenseForm.formState.errors.amount && (
                    <p id="exp-amount-error" role="alert" className="text-xs text-negative">
                      {expenseForm.formState.errors.amount.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="exp-payer">Paid by</Label>
                  <NativeSelect id="exp-payer" {...expenseForm.register("paid_by_member_id")}>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="exp-category">Type</Label>
                  <NativeSelect id="exp-category" className="min-w-0" {...expenseForm.register("category")}>
                    <option value="one_off">One-off</option>
                    <option value="recurring">Monthly bill</option>
                  </NativeSelect>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="exp-due">Due date (optional)</Label>
                  <Input
                    id="exp-due"
                    type="date"
                    className="h-11 w-full min-w-0 appearance-none"
                    {...expenseForm.register("due_date")}
                  />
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
                <Input
                  id="inst-title"
                  placeholder="e.g. Electric fan, Shopee order"
                  className="h-11"
                  aria-invalid={!!installmentForm.formState.errors.title}
                  aria-describedby={installmentForm.formState.errors.title ? "inst-title-error" : undefined}
                  {...installmentForm.register("title")}
                />
                {installmentForm.formState.errors.title && (
                  <p id="inst-title-error" role="alert" className="text-xs text-negative">
                    {installmentForm.formState.errors.title.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="inst-amount">{instMode === "total" ? "Total price" : "Monthly"}</Label>
                    <button
                      type="button"
                      onClick={() => installmentForm.setValue("amount_mode", instMode === "total" ? "monthly" : "total")}
                      className="rounded text-xs font-medium text-muted-foreground underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Use {instMode === "total" ? "monthly" : "total"}
                    </button>
                  </div>
                  <PesoInput
                    id="inst-amount"
                    placeholder="0.00"
                    className="font-semibold"
                    aria-invalid={!!installmentForm.formState.errors.amount}
                    aria-describedby={installmentForm.formState.errors.amount ? "inst-amount-error" : undefined}
                    {...installmentForm.register("amount")}
                  />
                  {installmentForm.formState.errors.amount && (
                    <p id="inst-amount-error" role="alert" className="text-xs text-negative">
                      {installmentForm.formState.errors.amount.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inst-fee">Interest / fee</Label>
                  <PesoInput id="inst-fee" placeholder="0.00" {...installmentForm.register("fee")} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Installment term</Label>
                <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Installment term">
                  {TERMS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={instTerm === t}
                      onClick={() => {
                        installmentForm.setValue("term_months", t);
                        if (installmentForm.getValues("already_paid") >= t) {
                          installmentForm.setValue("already_paid", Math.max(0, t - 1));
                        }
                      }}
                      className={cn(
                        "h-11 rounded-xl border text-sm font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        instTerm === t
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t} mo
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="inst-cycle">First billing cycle</Label>
                  <Input
                    id="inst-cycle"
                    type="month"
                    className="h-11 w-full min-w-0 appearance-none tabular-nums"
                    {...installmentForm.register("first_cycle_month")}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="inst-paid">Already paid</Label>
                  <Input
                    id="inst-paid"
                    type="number"
                    min={0}
                    max={Math.max(0, instTerm - 1)}
                    className="h-11 w-full min-w-0 tabular-nums"
                    {...installmentForm.register("already_paid", {
                      setValueAs: (v) => (v === "" || v === null || v === undefined ? 0 : Number(v)),
                    })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="inst-payer">Paid by</Label>
                  <NativeSelect id="inst-payer" className="min-w-0" {...installmentForm.register("paid_by_member_id")}>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {myAccounts.length > 0 && (
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="inst-account">Billing account</Label>
                    <NativeSelect
                      id="inst-account"
                      className="min-w-0"
                      {...installmentForm.register("billing_account_id", {
                        onChange: (e) => {
                          const acct = myAccounts.find((a) => a.id === e.target.value);
                          if (acct?.cutoff_day) {
                            installmentForm.setValue("first_cycle_month", firstCycleForPurchase(acct.cutoff_day));
                          }
                        },
                      })}
                    >
                      {myAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                          {a.due_day ? ` (due ${ordinal(a.due_day)})` : ""}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                )}
              </div>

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
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment direction">
                <button
                  type="button"
                  role="radio"
                  aria-checked={settleDirection === "paid"}
                  onClick={() => {
                    setSettleDirection("paid");
                    settleForm.setValue("from_member_id", viewer.id);
                    settleForm.setValue("to_member_id", settleCounterparty);
                  }}
                  className={cn(
                    "h-11 rounded-xl border text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    settleDirection === "paid"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  I paid
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={settleDirection === "received"}
                  onClick={() => {
                    setSettleDirection("received");
                    settleForm.setValue("from_member_id", settleCounterparty);
                    settleForm.setValue("to_member_id", viewer.id);
                  }}
                  className={cn(
                    "h-11 rounded-xl border text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    settleDirection === "received"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  I received
                </button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="add-settle-other">{settleDirection === "paid" ? "Paid to" : "Received from"}</Label>
                <NativeSelect
                  id="add-settle-other"
                  value={settleCounterparty}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSettleCounterparty(id);
                    if (settleDirection === "paid") {
                      settleForm.setValue("from_member_id", viewer.id);
                      settleForm.setValue("to_member_id", id);
                    } else {
                      settleForm.setValue("from_member_id", id);
                      settleForm.setValue("to_member_id", viewer.id);
                    }
                  }}
                >
                  {otherMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="add-settle-amount">Amount</Label>
                <PesoInput
                  id="add-settle-amount"
                  placeholder="0.00"
                  className="h-12 pl-8 text-lg font-semibold"
                  aria-invalid={!!settleForm.formState.errors.amount}
                  aria-describedby={settleForm.formState.errors.amount ? "add-settle-amount-error" : undefined}
                  {...settleForm.register("amount")}
                />
                {settleForm.formState.errors.amount && (
                  <p id="add-settle-amount-error" role="alert" className="text-xs text-negative">
                    {settleForm.formState.errors.amount.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Method</Label>
                  <span className="text-xs font-medium text-muted-foreground">{settleMethod}</span>
                </div>
                <MethodPicker value={settleMethod} onChange={(m) => settleForm.setValue("method", m)} />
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
  );
}
