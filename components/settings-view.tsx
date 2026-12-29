"use client";

import { useMemo, useState, useTransition } from "react";
import { NavLink } from "@/components/nav-progress";
import { ChevronRight, CreditCard, Home, LogOut, Palette, Pencil, Plus, Repeat, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import {
  deleteBillingAccount,
  deleteTemplate,
  inviteMember,
  removeMember,
  renameHousehold,
  saveBillingAccount,
  saveTemplate,
} from "@/app/actions";
import { MemberAvatar } from "@/components/member-avatar";
import { SplitEditor } from "@/components/split-editor";
import { ThemeSegmented } from "@/components/theme-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { PesoInput } from "@/components/ui/peso-input";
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

export function SettingsView({ household, viewer, isOwner, members, accounts, templates }: Props) {
  const [pending, startTransition] = useTransition();

  // Household name
  const [homeName, setHomeName] = useState(household.name);

  // Destructive confirmation state
  const [confirmDelete, setConfirmDelete] = useState<
    | { type: "member"; id: string; name: string }
    | { type: "account"; account: BillingAccount }
    | { type: "template"; id: string; title: string }
    | null
  >(null);

  // Invite drawer
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "owner">("member");

  // Billing accounts drawer (only cycles owned by the current member)
  const cycleAccounts = accounts.filter(
    (a) =>
      (!a.owner_member_id || a.owner_member_id === viewer.id) &&
      (a.cutoff_day !== null || a.due_day !== null || /spay|card|credit|loan|bank/i.test(a.name)),
  );
  const [acctOpen, setAcctOpen] = useState(false);
  const [acctId, setAcctId] = useState<string | undefined>(undefined);
  const [acctName, setAcctName] = useState("");
  const [acctCutoff, setAcctCutoff] = useState("");
  const [acctDue, setAcctDue] = useState("27");

  const openNewAccount = () => {
    setAcctId(undefined);
    setAcctName(`${viewer.display_name}'s SPayLater`);
    setAcctCutoff("");
    setAcctDue("27");
    setAcctOpen(true);
  };

  const openEditAccount = (a: BillingAccount) => {
    setAcctId(a.id);
    setAcctName(a.name);
    setAcctCutoff(a.cutoff_day ? String(a.cutoff_day) : "");
    setAcctDue(String(a.due_day ?? 27));
    setAcctOpen(true);
  };

  // Template drawer
  const [tplOpen, setTplOpen] = useState(false);
  const [tplMode, setTplMode] = useState<"bill" | "allowance">("bill");
  const [tplId, setTplId] = useState<string | undefined>(undefined);
  const [tplTitle, setTplTitle] = useState("");
  const [tplPayer, setTplPayer] = useState(viewer.id);
  const [tplAllowanceFrom, setTplAllowanceFrom] = useState(() => members.find((m) => m.id !== viewer.id)?.id ?? viewer.id);
  const [tplAllowanceTo, setTplAllowanceTo] = useState(viewer.id);
  const [tplDay, setTplDay] = useState("5");
  const [tplSecondDay, setTplSecondDay] = useState("");
  const [tplAmount, setTplAmount] = useState("");
  const [tplSplit, setTplSplit] = useState<SplitRule>({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });

  const openNewTemplate = () => {
    setTplId(undefined);
    setTplMode("bill");
    setTplTitle("");
    setTplPayer(viewer.id);
    setTplAllowanceFrom(members.find((m) => m.id !== viewer.id)?.id ?? viewer.id);
    setTplAllowanceTo(viewer.id);
    setTplDay("5");
    setTplSecondDay("");
    setTplAmount("");
    setTplSplit({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });
    setTplOpen(true);
  };

  const openEditTemplate = (t: RecurringTemplate) => {
    const isAllowance =
      t.default_splits_json.mode === "full" &&
      t.default_splits_json.shares.length === 1 &&
      t.default_splits_json.shares[0].member_id !== t.default_payer_id &&
      /allowance/i.test(t.title);
    setTplId(t.id);
    setTplMode(isAllowance ? "allowance" : "bill");
    setTplTitle(t.title);
    setTplPayer(t.default_payer_id);
    setTplAllowanceFrom(t.default_splits_json.shares[0]?.member_id ?? members.find((m) => m.id !== t.default_payer_id)?.id ?? viewer.id);
    setTplAllowanceTo(t.default_payer_id);
    setTplDay(String(t.billing_day));
    setTplSecondDay(t.default_splits_json.second_day ? String(t.default_splits_json.second_day) : "");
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
      setInviteOpen(false);
      toast.success("Member added");
    });
  };

  const handleRemoveMember = (id: string, name: string) => {
    startTransition(async () => {
      const res = await removeMember(id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Removed ${name}`);
    });
  };

  const handleSaveBilling = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCutoff = acctCutoff.trim();
    const cutoffNum = trimmedCutoff ? Number(trimmedCutoff) : null;
    if (cutoffNum !== null && (!Number.isInteger(cutoffNum) || cutoffNum < 1 || cutoffNum > 31)) {
      toast.error("Cut-off day must be between 1 and 31.");
      return;
    }
    startTransition(async () => {
      const res = await saveBillingAccount({
        id: acctId,
        name: acctName,
        cutoff_day: cutoffNum,
        due_day: Number(acctDue),
      });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(acctId ? `${acctName} updated` : `${acctName} added`);
        setAcctOpen(false);
      }
    });
  };

  const handleDeleteBilling = (a: BillingAccount) => {
    startTransition(async () => {
      const res = await deleteBillingAccount(a.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Removed ${a.name}`);
    });
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = tplAmount.trim() ? parsePeso(tplAmount) : null;
    if (tplAmount.trim() && (parsedAmount === null || parsedAmount < 0)) {
      toast.error("Enter a valid amount or leave it blank.");
      return;
    }
    if (tplMode === "allowance" && tplAllowanceFrom === tplAllowanceTo) {
      toast.error("Pick two different people.");
      return;
    }
    const firstDay = Number(tplDay);
    const secondDay = tplMode === "allowance" && tplSecondDay.trim() ? Number(tplSecondDay) : null;
    if (secondDay !== null && (!Number.isInteger(secondDay) || secondDay < 1 || secondDay > 31 || secondDay === firstDay)) {
      toast.error("Enter a different 2nd day between 1 and 31.");
      return;
    }

    const defaultPayerId = tplMode === "allowance" ? tplAllowanceTo : tplPayer;
    const split: SplitRule =
      tplMode === "allowance"
        ? { mode: "full", shares: [{ member_id: tplAllowanceFrom }], second_day: secondDay }
        : { ...tplSplit, second_day: null };

    startTransition(async () => {
      const res = await saveTemplate({
        id: tplId,
        title: tplTitle,
        default_payer_id: defaultPayerId,
        billing_day: firstDay,
        default_amount_centavos: parsedAmount,
        split,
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

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">Settings</h1>
      </header>

      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="space-y-6">
      {/* Your Profile link */}
      <NavLink
        href="/profile"
        className="flex items-center justify-between gap-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs transition-colors hover:bg-muted/30"
      >
        <div className="flex min-w-0 items-center gap-3">
          <MemberAvatar name={viewer.display_name} src={viewer.avatar_url} className="size-11 text-sm ring-2 ring-primary/25" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{viewer.display_name}</p>
            <p className="truncate text-xs text-muted-foreground">{viewer.email}</p>
          </div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </NavLink>

      {/* Payment history link */}
      <NavLink
        href="/history"
        className="flex items-center justify-between gap-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs transition-colors hover:bg-muted/30"
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Payment history</p>
          <p className="text-xs text-muted-foreground">Past settlements & CSV export</p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </NavLink>

      {/* Household */}
      {isOwner && (
        <section className="space-y-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-xl bg-[#ff5f3d]/15 text-[#d93f21] dark:text-[#ff8a6b]">
              <Home className="size-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-xs font-semibold text-foreground">Household</h2>
          </div>
          <form onSubmit={handleSaveHousehold} className="flex gap-2">
            <Input
              aria-label="Household name"
              value={homeName}
              onChange={(e) => setHomeName(e.target.value)}
              placeholder="Household name"
              className="h-10"
            />
            <Button type="submit" size="sm" className="h-10" disabled={pending || homeName.trim() === household.name}>
              Save
            </Button>
          </form>
        </section>
      )}

      {/* Members */}
      <section className="space-y-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300">
              <Users className="size-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-xs font-semibold text-foreground">Members</h2>
          </div>
          {isOwner && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setInviteOpen(true)}
            >
              <Plus className="size-3.5" />
              <span>Add</span>
            </Button>
          )}
        </div>
        <div className="divide-y divide-border">
          {members.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 items-center gap-3">
                <MemberAvatar name={m.display_name} src={m.avatar_url} className="size-8 text-[11px]" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">{m.display_name}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {m.role}
                    </span>
                    {!m.auth_user_id && (
                      <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-[10px] text-warning">
                        Pending
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                </div>
              </div>
              {isOwner && m.id !== viewer.id && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={pending}
                  aria-label={`Remove ${m.display_name}`}
                  onClick={() => setConfirmDelete({ type: "member", id: m.id, name: m.display_name })}
                  className="shrink-0 text-muted-foreground hover:text-negative"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}
        </div>
      </section>

        </div>

        <div className="space-y-6">
      {/* Billing Accounts & Cycles */}
      <section className="space-y-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-xl bg-violet-500/15 text-violet-700 dark:text-violet-300">
              <CreditCard className="size-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-xs font-semibold text-foreground">Billing cycles</h2>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={openNewAccount}>
            <Plus className="size-3.5" />
            <span>Add</span>
          </Button>
        </div>

        {cycleAccounts.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No billing cycles yet. Add a card or SPayLater account to track cut-off dates.</p>
        ) : (
          <div className="divide-y divide-border">
            {cycleAccounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{a.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.cutoff_day ? `Cut-off ${ordinal(a.cutoff_day)} · ` : ""}Due {ordinal(a.due_day ?? 27)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => openEditAccount(a)}
                    aria-label={`Edit ${a.name}`}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </Button>
                  {cycleAccounts.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={pending}
                      onClick={() => setConfirmDelete({ type: "account", account: a })}
                      aria-label={`Delete ${a.name}`}
                      className="text-muted-foreground hover:text-negative"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recurring Bill Templates */}
      <section className="space-y-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <Repeat className="size-3.5" aria-hidden="true" />
            </span>
            <h2 className="text-xs font-semibold text-foreground">Recurring bills</h2>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={openNewTemplate}>
            <Plus className="size-3.5" />
            <span>Add</span>
          </Button>
        </div>

        {templates.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No recurring bills yet. Add monthly utilities or allowances to auto-generate drafts.</p>
        ) : (
          <div className="divide-y divide-border">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{t.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {memberMap.get(t.default_payer_id)?.display_name ?? "Owner"} ·{" "}
                    {t.default_splits_json.second_day
                      ? `${ordinal(t.billing_day)} & ${ordinal(t.default_splits_json.second_day)}`
                      : `due ${ordinal(t.billing_day)}`}
                    {t.default_amount_centavos ? ` · ${formatPeso(t.default_amount_centavos)}` : " · variable"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => openEditTemplate(t)}
                    aria-label={`Edit ${t.title}`}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={pending}
                    onClick={() => setConfirmDelete({ type: "template", id: t.id, title: t.title })}
                    aria-label={`Delete ${t.title}`}
                    className="text-muted-foreground hover:text-negative"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Appearance */}
      <section className="space-y-3 rounded-3xl border border-border/80 bg-card p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <Palette className="size-3.5" aria-hidden="true" />
          </span>
          <h2 className="text-xs font-semibold text-foreground">Appearance</h2>
        </div>
        <ThemeSegmented />
      </section>

      {/* Sign out */}
      <form action="/auth/signout" method="post">
        <Button type="submit" variant="outline" size="lg" className="w-full text-negative hover:text-negative">
          <LogOut className="size-4" />
          <span>Sign out</span>
        </Button>
      </form>
        </div>
      </div>

      {/* Add Member Drawer */}
      <Drawer open={inviteOpen} onOpenChange={setInviteOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>Add member</DrawerTitle>
              <DrawerDescription className="sr-only">
                Invite a household member using their Google email address.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleInvite} className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-name">Name</Label>
                  <Input
                    id="invite-name"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="e.g. Mom"
                    className="h-11"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-role">Role</Label>
                  <NativeSelect
                    id="invite-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as "member" | "owner")}
                  >
                    <option value="member">Member</option>
                    <option value="owner">Owner</option>
                  </NativeSelect>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Google email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="h-11"
                  required
                />
              </div>
              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Adding…" : "Add member"}
              </Button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>

      {/* Billing Account Drawer */}
      <Drawer open={acctOpen} onOpenChange={setAcctOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>{acctId ? "Edit billing cycle" : "New billing cycle"}</DrawerTitle>
              <DrawerDescription className="sr-only">
                Configure the account name, statement cut-off day, and monthly due day.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSaveBilling} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="acct-name">Account name</Label>
                <Input
                  id="acct-name"
                  value={acctName}
                  onChange={(e) => setAcctName(e.target.value)}
                  placeholder="e.g. Micah's SPayLater"
                  className="h-11"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="acct-cutoff">Cut-off day (optional)</Label>
                  <Input
                    id="acct-cutoff"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="Optional"
                    value={acctCutoff}
                    onChange={(e) => setAcctCutoff(e.target.value)}
                    className="h-11 tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acct-due">Due day</Label>
                  <Input
                    id="acct-due"
                    type="number"
                    min={1}
                    max={31}
                    value={acctDue}
                    onChange={(e) => setAcctDue(e.target.value)}
                    className="h-11 tabular-nums"
                    required
                  />
                </div>
              </div>
              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Saving…" : "Save billing account"}
              </Button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>

      {/* Template Drawer */}
      <Drawer open={tplOpen} onOpenChange={setTplOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
            <DrawerHeader className="px-0">
              <DrawerTitle>{tplId ? "Edit recurring" : "New recurring"}</DrawerTitle>
              <DrawerDescription className="sr-only">
                Configure a recurring shared bill or allowance template.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSaveTemplate} className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Template type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tplMode === "bill"}
                  onClick={() => setTplMode("bill")}
                  className={`h-9 rounded-lg text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tplMode === "bill" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Shared bill
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tplMode === "allowance"}
                  onClick={() => {
                    setTplMode("allowance");
                    if (!tplTitle.trim()) setTplTitle("Allowance");
                  }}
                  className={`h-9 rounded-lg text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tplMode === "allowance" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Allowance
                </button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-title">{tplMode === "allowance" ? "Name" : "Bill name"}</Label>
                <Input
                  id="tpl-title"
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder={tplMode === "allowance" ? "e.g. Allowance (5th)" : "e.g. Meralco, DITO Broadband"}
                  className="h-11"
                  required
                />
              </div>

              {tplMode === "allowance" ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-from">From</Label>
                      <NativeSelect id="tpl-from" value={tplAllowanceFrom} onChange={(e) => setTplAllowanceFrom(e.target.value)}>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-to">To</Label>
                      <NativeSelect id="tpl-to" value={tplAllowanceTo} onChange={(e) => setTplAllowanceTo(e.target.value)}>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-day">1st day</Label>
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
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-day-2">2nd day</Label>
                      <Input
                        id="tpl-day-2"
                        type="number"
                        min={1}
                        max={31}
                        value={tplSecondDay}
                        onChange={(e) => setTplSecondDay(e.target.value)}
                        placeholder="e.g. 20"
                        className="h-11 tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-amount">Amount</Label>
                      <PesoInput
                        id="tpl-amount"
                        value={tplAmount}
                        onChange={(e) => setTplAmount(e.target.value)}
                        placeholder="2500"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-payer">Default payer</Label>
                      <NativeSelect id="tpl-payer" value={tplPayer} onChange={(e) => setTplPayer(e.target.value)}>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name}
                          </option>
                        ))}
                      </NativeSelect>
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
                    <PesoInput
                      id="tpl-amount"
                      value={tplAmount}
                      onChange={(e) => setTplAmount(e.target.value)}
                      placeholder="Optional (e.g. 1499.00)"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Default split</Label>
                    <SplitEditor
                      key={tplId ?? "new"}
                      members={members}
                      totalCentavos={parsePeso(tplAmount) ?? 0}
                      value={tplSplit}
                      onChange={setTplSplit}
                      allowNoTotal
                    />
                  </div>
                </>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDelete?.type === "member"
                ? `Remove ${confirmDelete.name}?`
                : confirmDelete?.type === "account"
                  ? `Remove ${confirmDelete.account.name}?`
                  : confirmDelete?.type === "template"
                    ? `Delete ${confirmDelete.title}?`
                    : "Confirm removal"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete?.type === "member"
                ? "They will lose access to this household. Existing shared expenses remain in history."
                : confirmDelete?.type === "account"
                  ? "This billing cycle will be removed from future installment forms."
                  : confirmDelete?.type === "template"
                    ? "Future months will no longer auto-generate drafts for this recurring bill."
                    : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete?.type === "member") {
                  handleRemoveMember(confirmDelete.id, confirmDelete.name);
                } else if (confirmDelete?.type === "account") {
                  handleDeleteBilling(confirmDelete.account);
                } else if (confirmDelete?.type === "template") {
                  handleDeleteTemplate(confirmDelete.id);
                }
                setConfirmDelete(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
