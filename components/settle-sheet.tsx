"use client";

import { useEffect, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { recordSettlement } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centavosToInput, formatPeso, parsePeso, type Centavos } from "@/lib/money";
import { formatCycle } from "@/lib/cycle";
import { SETTLEMENT_METHODS, type Member, type SettlementMethod } from "@/lib/types";
import { cn } from "@/lib/utils";

const formSchema = z
  .object({
    from_member_id: z.string().min(1),
    to_member_id: z.string().min(1),
    amount: z.string().min(1, "Enter an amount."),
    method: z.enum(["GCash", "Maya", "Bank Transfer", "Cash"]),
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
  preset: SettlePreset | null;
};

export function SettleSheet({ open, onOpenChange, cycle, members, preset }: Props) {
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

  const onSubmit = form.handleSubmit((values) => {
    const amountCentavos = parsePeso(values.amount);
    if (!amountCentavos || amountCentavos <= 0) return;

    startTransition(async () => {
      const res = await recordSettlement({
        from_member_id: values.from_member_id,
        to_member_id: values.to_member_id,
        amount_centavos: amountCentavos,
        cycle_month: cycle,
        method: values.method,
        note: values.note?.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Recorded ${formatPeso(amountCentavos)} via ${values.method}`);
      onOpenChange(false);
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
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="settle-from">From</Label>
                <select
                  id="settle-from"
                  value={fromId}
                  onChange={(e) => form.setValue("from_member_id", e.target.value, { shouldValidate: true })}
                  className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settle-to">To</Label>
                <select
                  id="settle-to"
                  value={toId}
                  onChange={(e) => form.setValue("to_member_id", e.target.value, { shouldValidate: true })}
                  className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {form.formState.errors.to_member_id && (
              <p className="text-xs text-negative">{form.formState.errors.to_member_id.message}</p>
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
              <Label>Method</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SETTLEMENT_METHODS.map((m: SettlementMethod) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => form.setValue("method", m)}
                    className={cn(
                      "h-11 rounded-xl border px-3 text-sm font-medium transition-colors",
                      method === m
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
