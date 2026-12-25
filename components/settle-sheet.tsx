"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { recordSettlement } from "@/app/actions";
import { MethodPicker } from "@/components/method-picker";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centavosToInput, formatPeso, parsePeso, sumCentavos, type Centavos } from "@/lib/money";
import { formatCycle } from "@/lib/cycle";
import { type Expense, type Member, type SettlementMethod } from "@/lib/types";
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

export function SettleSheet({ open, onOpenChange, cycle, members, expenses, preset, onOptimisticSubmit }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      from_member_id: preset?.fromMemberId ?? members[1]?.id ?? members[0]?.id ?? "",
      to_member_id: preset?.toMemberId ?? members[0]?.id ?? "",
      amount: preset && preset.amountCentavos > 0 ? centavosToInput(preset.amountCentavos) : "",
      method: "GCash",
      note: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      from_member_id: preset?.fromMemberId ?? members[1]?.id ?? members[0]?.id ?? "",
      to_member_id: preset?.toMemberId ?? members[0]?.id ?? "",
      amount: preset && preset.amountCentavos > 0 ? centavosToInput(preset.amountCentavos) : "",
      method: "GCash",
      note: "",
    });
  }, [open, preset, members, form]);

  const method = useWatch({ control: form.control, name: "method" });
  const fromId = useWatch({ control: form.control, name: "from_member_id" });
  const toId = useWatch({ control: form.control, name: "to_member_id" });

  // Unpaid expenses in this cycle where `toId` paid and `fromId` owes a share.
  const payableItems = useMemo(() => {
    return expenses
      .filter((e) => e.status !== "draft" && e.status !== "paid" && e.paid_by_member_id === toId)
      .map((e) => {
        const share = e.expense_splits.find((s) => s.member_id === fromId)?.owed_centavos ?? 0;
        const suffix =
          e.category === "installment" && e.installment_no && e.installment_total
            ? ` (${e.installment_no}/${e.installment_total})`
            : "";
        return { id: e.id, title: `${e.title}${suffix}`, share };
      })
      .filter((item) => item.share > 0);
  }, [expenses, fromId, toId]);

  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => payableItems.some((item) => item.id === id)),
    [selectedIds, payableItems],
  );

  const selectFullBalance = () => {
    setSelectedIds([]);
    if (preset && preset.fromMemberId === fromId && preset.toMemberId === toId && preset.amountCentavos > 0) {
      form.setValue("amount", centavosToInput(preset.amountCentavos), { shouldValidate: true });
    } else if (payableItems.length > 0) {
      form.setValue("amount", centavosToInput(sumCentavos(payableItems.map((i) => i.share))), { shouldValidate: true });
    }
    form.setValue("note", "");
  };

  const toggleItem = (item: { id: string; title: string; share: Centavos }) => {
    const exists = activeSelectedIds.includes(item.id);
    const next = exists ? activeSelectedIds.filter((x) => x !== item.id) : [...activeSelectedIds, item.id];
    setSelectedIds(next);
    if (next.length === 0) {
      selectFullBalance();
      return;
    }
    const picked = payableItems.filter((i) => next.includes(i.id));
    form.setValue("amount", centavosToInput(sumCentavos(picked.map((i) => i.share))), { shouldValidate: true });
    form.setValue("note", picked.map((i) => i.title).join(", "));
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
            <DrawerTitle>Record settlement</DrawerTitle>
            <DrawerDescription>Log a full or partial payment for {formatCycle(cycle)}.</DrawerDescription>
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
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Full balance
                  </button>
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
                            ? "border-foreground bg-foreground text-background"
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
