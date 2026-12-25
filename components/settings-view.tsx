"use client";

import { useState, useTransition } from "react";
import { LogOut, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  deleteTemplate,
  inviteMember,
  removeInvite,
  renameHousehold,
  renameMember,
  saveTemplate,
  updateBillingAccount,
} from "@/app/actions";
import { SplitEditor } from "@/components/split-editor";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ordinal } from "@/lib/cycle";
import { centavosToInput, formatPeso, parsePeso } from "@/lib/money";
import type { AllowedEmail, BillingAccount, Household, Member, RecurringTemplate, SplitRule } from "@/lib/types";

type Props = {
  household: Household;
  viewer: Member;
  isOwner: boolean;
  members: Member[];
  accounts: BillingAccount[];
  templates: RecurringTemplate[];
  invites: AllowedEmail[];
};

export function SettingsView({ household, viewer, isOwner, members, accounts, templates, invites }: Props) {
  const [pending, startTransition] = useTransition();

  // Household name
  const [homeName, setHomeName] = useState(household.name);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "owner">("member");

  // SPayLater / billing accounts
  const spay = accounts.find((a) => /spay/i.test(a.name)) ?? accounts.find((a) => a.due_day !== null) ?? null;
  const [cutoffDay, setCutoffDay] = useState(String(spay?.cutoff_day ?? 5));
  const [dueDay, setDueDay] = useState(String(spay?.due_day ?? 27));

  // Member inline rename
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberNameDraft, setMemberNameDraft] = useState("");

  // Template drawer
  const [tplOpen, setTplOpen] = useState(false);
  const [tplId, setTplId] = useState<string | undefined>(undefined);
  const [tplTitle, setTplTitle] = useState("");
  const [tplPayer, setTplPayer] = useState(viewer.id);
  const [tplDay, setTplDay] = useState("15");
  const [tplAmount, setTplAmount] = useState("");
  const [tplSplit, setTplSplit] = useState<SplitRule>({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });

  const openNewTemplate = () => {
    setTplId(undefined);
    setTplTitle("");
    setTplPayer(members.find((m) => m.role === "owner")?.id ?? viewer.id);
    setTplDay("15");
    setTplAmount("");
    setTplSplit({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });
    setTplOpen(true);
  };

  const openEditTemplate = (t: RecurringTemplate) => {
    setTplId(t.id);
    setTplTitle(t.title);
    setTplPayer(t.default_payer_id);
    setTplDay(String(t.billing_day));
    setTplAmount(t.default_amount_centavos ? centavosToInput(t.default_amount_centavos) : "");
    setTplSplit(t.default_splits_json);
    setTplOpen(true);
  };

  const handleSaveHousehold = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await renameHousehold(homeName);
      if (!res.ok) toast.error(res.error);
      else toast.success("Household updated");
    });
  };

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await inviteMember({ email: inviteEmail, display_name: inviteName, role: inviteRole });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setInviteEmail("");
      setInviteName("");
      setInviteRole("member");
      toast.success("Member invited");
    });
  };

  const handleRemoveInvite = (email: string) => {
    startTransition(async () => {
      const res = await removeInvite(email);
      if (!res.ok) toast.error(res.error);
      else toast.success("Invite removed");
    });
  };

  const handleRenameMember = (id: string) => {
    startTransition(async () => {
      const res = await renameMember(id, memberNameDraft);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Name updated");
        setEditingMemberId(null);
      }
    });
  };

  const handleSaveBilling = (e: React.FormEvent) => {
    e.preventDefault();
    if (!spay) return;
    startTransition(async () => {
      const res = await updateBillingAccount({
        id: spay.id,
        cutoff_day: Number(cutoffDay),
        due_day: Number(dueDay),
      });
      if (!res.ok) toast.error(res.error);
      else toast.success(`${spay.name} cycle saved`);
    });
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = tplAmount.trim() ? parsePeso(tplAmount) : null;
    if (tplAmount.trim() && (parsedAmount === null || parsedAmount < 0)) {
      toast.error("Enter a valid default amount or leave it blank.");
      return;
    }
    startTransition(async () => {
      const res = await saveTemplate({
        id: tplId,
        title: tplTitle,
        default_payer_id: tplPayer,
        billing_day: Number(tplDay),
        default_amount_centavos: parsedAmount,
        split: tplSplit,
        is_active: true,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(tplId ? "Template updated" : "Template added");
      setTplOpen(false);
    });
  };

  const handleDeleteTemplate = (id: string) => {
    startTransition(async () => {
      const res = await deleteTemplate(id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Template deleted");
    });
  };

  const memberMap = new Map(members.map((m) => [m.id, m]));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">Settings</h1>
        <p className="text-xs text-muted-foreground">
          Signed in as {viewer.email} ({viewer.role})
        </p>
      </header>

      {/* Household */}
      {isOwner && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <h2 className="text-sm font-semibold text-foreground">Household</h2>
          <form onSubmit={handleSaveHousehold} className="flex gap-2">
            <Input
              value={homeName}
              onChange={(e) => setHomeName(e.target.value)}
              placeholder="Household name"
              className="h-11"
            />
            <Button type="submit" disabled={pending || homeName.trim() === household.name}>
              Save
            </Button>
          </form>
        </section>
      )}

      {/* Members & Invited Emails */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <h2 className="text-sm font-semibold text-foreground">Family members</h2>
        <div className="divide-y divide-border">
          {members.map((m) => {
            const canRename = isOwner || m.id === viewer.id;
            const isEditing = editingMemberId === m.id;
            return (
              <div key={m.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                {isEditing ? (
                  <div className="flex flex-1 items-center gap-2">
                    <Input
                      value={memberNameDraft}
                      onChange={(e) => setMemberNameDraft(e.target.value)}
                      className="h-10"
                      autoFocus
                    />
                    <Button type="button" size="sm" disabled={pending} onClick={() => handleRenameMember(m.id)}>
                      Save
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setEditingMemberId(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">{m.display_name}</span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          {m.role}
                        </span>
                        {!m.auth_user_id && (
                          <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-[11px] text-warning">
                            Pending
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                    </div>
                    {canRename && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Rename ${m.display_name}`}
                        onClick={() => {
                          setEditingMemberId(m.id);
                          setMemberNameDraft(m.display_name);
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {isOwner && (
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-xs font-medium text-muted-foreground">Invite a Google email</p>
            <form onSubmit={handleInvite} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Name (e.g. Sister)"
                  className="h-11"
                  required
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "member" | "owner")}
                  className="h-11 rounded-xl border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="member">Member</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="h-11"
                  required
                />
                <Button type="submit" disabled={pending} className="shrink-0">
                  <UserPlus className="size-4" />
                  <span>Invite</span>
                </Button>
              </div>
            </form>

            {invites.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs text-muted-foreground">Allowed Google emails</p>
                {invites.map((inv) => (
                  <div key={inv.email} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">
                      {inv.email} <span className="text-muted-foreground">({inv.role})</span>
                    </span>
                    {inv.email !== viewer.email && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={pending}
                        onClick={() => handleRemoveInvite(inv.email)}
                        aria-label={`Remove ${inv.email}`}
                        className="h-8 w-8 text-muted-foreground hover:text-negative"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* SPayLater Billing Cycle */}
      {spay && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{spay.name} billing cycle</h2>
            <p className="text-xs text-muted-foreground">
              Currently cut-off on the {ordinal(spay.cutoff_day ?? 5)}, due on the {ordinal(spay.due_day ?? 27)}.
            </p>
          </div>
          {isOwner && (
            <form onSubmit={handleSaveBilling} className="grid grid-cols-3 items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="cutoff-day" className="text-xs">
                  Cut-off day
                </Label>
                <Input
                  id="cutoff-day"
                  type="number"
                  min={1}
                  max={31}
                  value={cutoffDay}
                  onChange={(e) => setCutoffDay(e.target.value)}
                  className="h-11 tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="due-day" className="text-xs">
                  Due day
                </Label>
                <Input
                  id="due-day"
                  type="number"
                  min={1}
                  max={31}
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  className="h-11 tabular-nums"
                />
              </div>
              <Button type="submit" disabled={pending}>
                Save
              </Button>
            </form>
          )}
        </section>
      )}

      {/* Recurring Bill Templates */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Recurring bill templates</h2>
            <p className="text-xs text-muted-foreground">Meralco, DITO, water, subscriptions</p>
          </div>
          {isOwner && (
            <Button type="button" variant="outline" size="sm" onClick={openNewTemplate}>
              <Plus className="size-3.5" />
              <span>Add</span>
            </Button>
          )}
        </div>

        {templates.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No recurring templates yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{t.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {memberMap.get(t.default_payer_id)?.display_name ?? "Owner"} · due {ordinal(t.billing_day)}
                    {t.default_amount_centavos ? ` · ${formatPeso(t.default_amount_centavos)}` : " · variable"}
                  </p>
                </div>
                {isOwner && (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => openEditTemplate(t)}
                      aria-label={`Edit ${t.title}`}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={pending}
                      onClick={() => handleDeleteTemplate(t.id)}
                      aria-label={`Delete ${t.title}`}
                      className="text-muted-foreground hover:text-negative"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sign out */}
      <form action="/auth/signout" method="post">
        <Button type="submit" variant="outline" size="lg" className="w-full text-negative hover:text-negative">
          <LogOut className="size-4" />
          <span>Sign out</span>
        </Button>
      </form>

      {/* Template Drawer */}
      <Drawer open={tplOpen} onOpenChange={setTplOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>{tplId ? "Edit template" : "New recurring bill"}</DrawerTitle>
              <DrawerDescription>Generates a monthly row you can fill in with one tap.</DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSaveTemplate} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-title">Bill name</Label>
                <Input
                  id="tpl-title"
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder="e.g. Meralco, DITO Broadband"
                  className="h-11"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-payer">Default payer</Label>
                  <select
                    id="tpl-payer"
                    value={tplPayer}
                    onChange={(e) => setTplPayer(e.target.value)}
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
                  <Label htmlFor="tpl-day">Typical due day</Label>
                  <Input
                    id="tpl-day"
                    type="number"
                    min={1}
                    max={31}
                    value={tplDay}
                    onChange={(e) => setTplDay(e.target.value)}
                    className="h-11 tabular-nums"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-amount">Fixed amount (leave blank for variable bills)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₱</span>
                  <Input
                    id="tpl-amount"
                    type="text"
                    inputMode="decimal"
                    value={tplAmount}
                    onChange={(e) => setTplAmount(e.target.value)}
                    placeholder="Optional (e.g. 1499.00)"
                    className="h-11 pl-7 tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Default split</Label>
                <SplitEditor
                  members={members}
                  totalCentavos={parsePeso(tplAmount) ?? 0}
                  value={tplSplit}
                  onChange={setTplSplit}
                  allowNoTotal
                />
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Saving…" : "Save template"}
              </Button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
