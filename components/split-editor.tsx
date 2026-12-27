"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { PesoInput } from "@/components/ui/peso-input";
import { formatPeso, parsePeso, type Centavos } from "@/lib/money";
import { resolveSplits } from "@/lib/split";
import type { Member, SplitMode, SplitRule } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  members: Member[];
  totalCentavos: Centavos;
  value: SplitRule;
  onChange: (next: SplitRule) => void;
  /** Draft templates without a fixed amount can omit exact mode validation. */
  allowNoTotal?: boolean;
};

const MODES: { id: SplitMode; label: string }[] = [
  { id: "equal", label: "Equal" },
  { id: "full", label: "100%" },
  { id: "exact", label: "Exact ₱" },
  { id: "percent", label: "Percent" },
];

function buildExactDrafts(members: Member[], shares: SplitRule["shares"]): Record<string, string> {
  const drafts: Record<string, string> = {};
  for (const m of members) {
    const val = shares.find((s) => s.member_id === m.id)?.value ?? 0;
    drafts[m.id] = val ? (val / 100).toFixed(2) : "";
  }
  return drafts;
}

export function SplitEditor({ members, totalCentavos, value, onChange, allowNoTotal = false }: Props) {
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const [exactDrafts, setExactDrafts] = useState<Record<string, string>>(() =>
    buildExactDrafts(members, value.shares),
  );

  const setMode = (mode: SplitMode) => {
    if (mode === value.mode) return;
    if (mode === "equal") {
      onChange({ mode: "equal", shares: members.map((m) => ({ member_id: m.id })) });
    } else if (mode === "full") {
      const target = members.find((m) => m.role !== "owner") ?? members[0];
      onChange({ mode: "full", shares: target ? [{ member_id: target.id }] : [] });
    } else if (mode === "percent") {
      const n = Math.max(1, members.length);
      const base = Math.floor(10000 / n);
      const rem = 10000 - base * n;
      onChange({
        mode: "percent",
        shares: members.map((m, i) => ({ member_id: m.id, value: base + (i === 0 ? rem : 0) })),
      });
    } else {
      const per = totalCentavos > 0 && members.length > 0 ? Math.floor(totalCentavos / members.length) : 0;
      const rem = totalCentavos > 0 && members.length > 0 ? totalCentavos - per * members.length : 0;
      const nextShares = members.map((m, i) => ({ member_id: m.id, value: per + (i === 0 ? rem : 0) }));
      setExactDrafts(buildExactDrafts(members, nextShares));
      onChange({ mode: "exact", shares: nextShares });
    }
  };

  const toggleEqualMember = (id: string) => {
    const current = value.shares.length ? value.shares.map((s) => s.member_id) : memberIds;
    const exists = current.includes(id);
    if (exists && current.length <= 1) return;
    const next = exists ? current.filter((x) => x !== id) : [...current, id];
    onChange({ mode: "equal", shares: next.map((member_id) => ({ member_id })) });
  };

  const setShareValue = (id: string, val: number) => {
    const map = new Map(value.shares.map((s) => [s.member_id, s.value ?? 0]));
    map.set(id, val);
    onChange({
      mode: value.mode,
      shares: members.map((m) => ({ member_id: m.id, value: map.get(m.id) ?? 0 })),
    });
  };

  const preview = useMemo(() => {
    if (totalCentavos <= 0 && allowNoTotal) return { ok: true as const, map: new Map<string, Centavos>() };
    try {
      const rows = resolveSplits(Math.max(0, totalCentavos), value, memberIds);
      return { ok: true as const, map: new Map(rows.map((r) => [r.member_id, r.owed_centavos])) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Check split values." };
    }
  }, [totalCentavos, value, memberIds, allowNoTotal]);

  const equalActive = new Set(value.shares.length ? value.shares.map((s) => s.member_id) : memberIds);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Split mode">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={value.mode === m.id}
            onClick={() => setMode(m.id)}
            className={cn(
              "h-9 rounded-lg text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value.mode === m.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {value.mode === "equal" && (
        <div className="flex flex-wrap gap-2">
          {members.map((m) => {
            const active = equalActive.has(m.id);
            const share = preview.ok ? preview.map.get(m.id) : undefined;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleEqualMember(m.id)}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{m.display_name}</span>
                {active && totalCentavos > 0 && share !== undefined && (
                  <span className="tabular-nums text-xs opacity-80">{formatPeso(share)}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {value.mode === "full" && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Member paying full amount">
          {members.map((m) => {
            const active = value.shares[0]?.member_id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange({ mode: "full", shares: [{ member_id: m.id }] })}
                className={cn(
                  "min-h-11 rounded-xl border px-4 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                100% {m.display_name}
              </button>
            );
          })}
        </div>
      )}

      {value.mode === "exact" && (
        <div className="space-y-2">
          {members.map((m) => {
            const draft = exactDrafts[m.id] ?? "";
            return (
              <div key={m.id} className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-foreground">{m.display_name}</span>
                <PesoInput
                  containerClassName="w-36"
                  aria-label={`${m.display_name} exact share in pesos`}
                  value={draft}
                  placeholder="0.00"
                  className="text-right"
                  onChange={(e) => {
                    const nextStr = e.target.value;
                    setExactDrafts((prev) => ({ ...prev, [m.id]: nextStr }));
                    const parsed = parsePeso(nextStr);
                    setShareValue(m.id, parsed && parsed > 0 ? parsed : 0);
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {value.mode === "percent" && (
        <div className="space-y-2">
          {members.map((m) => {
            const bps = value.shares.find((s) => s.member_id === m.id)?.value ?? 0;
            const share = preview.ok ? preview.map.get(m.id) : undefined;
            return (
              <div key={m.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground">{m.display_name}</div>
                  {totalCentavos > 0 && share !== undefined && (
                    <div className="text-xs text-muted-foreground tabular-nums">{formatPeso(share)}</div>
                  )}
                </div>
                <div className="relative w-28">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    step="0.5"
                    aria-label={`${m.display_name} percentage share`}
                    value={bps / 100}
                    className="h-11 pr-7 text-right tabular-nums"
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setShareValue(m.id, Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0);
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
                  >
                    %
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!preview.ok && totalCentavos > 0 && (
        <p role="alert" className="text-xs text-negative">
          {preview.error}
        </p>
      )}
    </div>
  );
}
