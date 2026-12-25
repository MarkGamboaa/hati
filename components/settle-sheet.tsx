"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { recordSettlement } from "@/app/actions";
import { MethodPicker } from "@/components/method-picker";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centavosToInput, formatPeso, parsePeso, sumCentavos, type Centavos } from "@/lib/money";
import { type BillingAccount, type Expense, type Member, type SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

const formSchema = z
  .object({
    from_member_id: z.string().min(1),
    to_member_id: z.string().min(1),
    amount: z.string().min(1, "Enter an amount."),
    method: z.enum(["GCash", "Maya", "MariBank", "Bank Transfer", "Cash"]),
    note: z.string().max(280).optional(),
  })
  .refine((v) => v.from_member_id !== v.to_member_id, {
    message: "Pick two different people.",
    path: ["to_member_id"],
  })
  .refine((v) => {
    const c = parsePeso(v.amount);
    return c !== null && c > 0;
  }, { message: "Enter a valid amount above ₱0.00.", path: ["amount"] });

type FormValues = z.infer<typeof formSchema>;

export type SettlePreset = {
  fromMemberId: string;
  toMemberId: string;
  amountCentavos: Centavos;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cycle: string;
  members: Member[];
  accounts?: BillingAccount[];
  expenses: Expense[];
  preset: SettlePreset | null;
  onOptimisticSubmit?: (payload: {
    from_member_id: string;
    to_member_id: string;
    amount_centavos: Centavos;
    method: SettlementMethod;
    note?: string;
    expense_ids?: string[];
  }) => void;
};

export function SettleSheet({ open, onOpenChange, cycle, members, accounts = [], expenses, preset, onOptimisticSubmit }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      from_member_id: preset?.fromMemberId ?? members[1]?.id ?? members[0]?.id ?? "",
      to_member_id: preset?.toMemberId ?? members[0]?.id ?? "",
      amount: preset && preset.amountCentavos > 0 ? centavosToInput(preset.amountCentavos) : "",
      method: "MariBank",
      note: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      from_member_id: preset?.fromMemberId ?? members[1]?.id ?? members[0]?.id ?? "",
      to_member_id: preset?.toMemberId ?? members[0]?.id ?? "",
      amount: preset && preset.amountCentavos > 0 ? centavosToInput(preset.amountCentavos) : "",
      method: "MariBank",
      note: "",
    });
  }, [open, preset, members, form]);

  const method = useWatch({ control: form.control, name: "method" });
  const fromId = useWatch({ control: form.control, name: "from_member_id" });
  const toId = useWatch({ control: form.control, name: "to_member_id" });

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  // All non-draft expenses in this cycle where `toId` paid and `fromId` owes a share.
  const payableItems = useMemo(() => {
    return expenses
      .filter((e) => e.status !== "draft" && e.paid_by_member_id === toId)
      .map((e) => {
        const share = e.expense_splits.find((s) => s.member_id === fromId)?.owed_centavos ?? 0;
        const suffix =
          e.category === "installment" && e.installment_no && e.installment_total
            ? ` (${e.installment_no}/${e.installment_total})`
            : "";
        const acct = e.category === "installment" && e.billing_account_id ? accountMap.get(e.billing_account_id) : null;
        const groupKey = e.category === "installment" ? (acct ? `acct:${acct.id}` : "installment") : null;
        const groupLabel = e.category === "installment" ? (acct ? acct.name : "Installments") : null;
        return {
          id: e.id,
          title: `${e.title}${suffix}`,
          share,
          paid: e.status === "paid",
          groupKey,
          groupLabel,
        };
      })
      .filter((item) => item.share > 0)
      .sort((a, b) => Number(a.paid) - Number(b.paid));
  }, [expenses, fromId, toId, accountMap]);

  // Group shortcuts (e.g. "Mark's SPayLater ₱1,953.32") when a billing cycle has 2+ items.
  const quickGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; ids: string[]; total: Centavos }>();
    for (const item of payableItems) {
      if (!item.groupKey || !item.groupLabel) continue;
      const g = map.get(item.groupKey) ?? { key: item.groupKey, label: item.groupLabel, ids: [], total: 0 };
      g.ids.push(item.id);
      g.total += item.share;
      map.set(item.groupKey, g);
    }
    return [...map.values()].filter((g) => g.ids.length >= 2);
  }, [payableItems]);

  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => payableItems.some((item) => item.id === id)),
    [selectedIds, payableItems],
  );

  const syncSelection = (next: string[]) => {
    setSelectedIds(next);
    if (next.length === 0) {
      if (preset && preset.fromMemberId === fromId && preset.toMemberId === toId && preset.amountCentavos > 0) {
        form.setValue("amount", centavosToInput(preset.amountCentavos), { shouldValidate: true });
      } else if (payableItems.length > 0) {
        form.setValue("amount", centavosToInput(sumCentavos(payableItems.map((i) => i.share))), { shouldValidate: true });
      }
      form.setValue("note", "");
      return;
    }

    const picked = payableItems.filter((i) => next.includes(i.id));
    form.setValue("amount", centavosToInput(sumCentavos(picked.map((i) => i.share))), { shouldValidate: true });

    // Build a concise note: collapse any fully-selected group to its group label.
    const nextSet = new Set(next);
    const coveredIds = new Set<string>();
    const labels: string[] = [];
    for (const g of quickGroups) {
      if (g.ids.every((id) => nextSet.has(id))) {
        labels.push(g.label);
        for (const id of g.ids) coveredIds.add(id);
      }
    }
    for (const item of picked) {
      if (!coveredIds.has(item.id)) labels.push(item.title);
    }
    form.setValue("note", labels.join(", "));
  };

  const selectFullBalance = () => syncSelection([]);

  const toggleGroup = (ids: string[]) => {
    const allSelected = ids.every((id) => activeSelectedIds.includes(id));
    const next = allSelected
      ? activeSelectedIds.filter((id) => !ids.includes(id))
      : [...new Set([...activeSelectedIds, ...ids])];
    syncSelection(next);
  };

  const toggleItem = (item: { id: string }) => {
    const exists = activeSelectedIds.includes(item.id);
    const next = exists ? activeSelectedIds.filter((x) => x !== item.id) : [...activeSelectedIds, item.id];
    syncSelection(next);
  };

  const onSubmit = form.handleSubmit((values) => {
    const amountCentavos = parsePeso(values.amount);
    if (!amountCentavos || amountCentavos <= 0) return;

    const payload = {
      from_member_id: values.from_member_id,
      to_member_id: values.to_member_id,
      amount_centavos: amountCentavos,
      cycle_month: cycle,
      method: values.method,
      note: values.note?.trim() || undefined,
      expense_ids: activeSelectedIds.length > 0 ? activeSelectedIds : undefined,
    };

    // Close immediately and update the UI optimistically; sync to Supabase in the background.
    setSelectedIds([]);
    onOpenChange(false);
    toast.success(`Recorded ${formatPeso(amountCentavos)} via ${values.method}`);

    if (onOptimisticSubmit) {
      onOptimisticSubmit(payload);
      return;
    }

    startTransition(async () => {
      const res = await recordSettlement(payload);
      if (!res.ok) toast.error(res.error);
    });
  });

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
          <DrawerHeader className="px-0">
            <DrawerTitle>Settle</DrawerTitle>
          </DrawerHeader>

          <form onSubmit={onSubmit} className="space-y-4 pt-2">
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">From</p>
                <p className="truncate font-semibold text-foreground">
                  {members.find((m) => m.id === fromId)?.display_name ?? "Member"}
                </p>
              </div>
              <span className="text-muted-foreground">→</span>
              <div className="min-w-0 text-right">
                <p className="text-[11px] text-muted-foreground">To</p>
                <p className="truncate font-semibold text-foreground">
                  {members.find((m) => m.id === toId)?.display_name ?? "Member"}
                </p>
              </div>
            </div>

            {payableItems.length > 0 && (
              <div className="space-y-1.5">
                <Label>Paying for</Label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={selectFullBalance}
                    className={cn(
                      "inline-flex h-10 items-center rounded-xl border px-3 text-xs font-medium transition-colors",
                      activeSelectedIds.length === 0
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Full balance
                  </button>
                  {quickGroups.map((g) => {
                    const active = g.ids.every((id) => activeSelectedIds.includes(id));
                    return (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => toggleGroup(g.ids)}
                        className={cn(
                          "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{g.label}</span>
                        <span className="tabular-nums opacity-75">{formatPeso(g.total)}</span>
                      </button>
                    );
                  })}
                  {payableItems.map((item) => {
                    const active = activeSelectedIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleItem(item)}
                        className={cn(
                          "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{item.title}</span>
                        <span className="tabular-nums opacity-75">{formatPeso(item.share)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="settle-amount">Amount</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-medium text-muted-foreground">
                  ₱
                </span>
                <Input
                  id="settle-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  className="h-12 pl-8 text-lg font-semibold tabular-nums"
                  {...form.register("amount")}
                />
              </div>
              {form.formState.errors.amount && (
                <p className="text-xs text-negative">{form.formState.errors.amount.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Method</Label>
                <span className="text-xs font-medium text-muted-foreground">{method}</span>
              </div>
              <MethodPicker value={method} onChange={(m) => form.setValue("method", m)} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settle-note">Note (optional)</Label>
              <Input id="settle-note" placeholder="e.g. GCash ref #1234" className="h-11" {...form.register("note")} />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              {pending ? "Saving…" : "Save payment"}
            </Button>
          </form>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
