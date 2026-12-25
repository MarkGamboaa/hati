import { cn } from "@/lib/utils";

export type DisplayStatus = "draft" | "unpaid" | "partial" | "paid" | "overdue";

const STYLES: Record<DisplayStatus, { label: string; className: string }> = {
  draft: {
    label: "Draft",
    className: "bg-warning-subtle text-warning border-warning/20",
  },
  unpaid: {
    label: "Unpaid",
    className: "bg-muted text-muted-foreground border-border",
  },
  partial: {
    label: "Partial",
    className: "bg-warning-subtle text-warning border-warning/20",
  },
  paid: {
    label: "Paid",
    className: "bg-positive-subtle text-positive border-positive/20",
  },
  overdue: {
    label: "Overdue",
    className: "bg-negative-subtle text-negative border-negative/20",
  },
};

export function StatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  const s = STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight",
        s.className,
        className,
      )}
    >
      {s.label}
    </span>
  );
}
