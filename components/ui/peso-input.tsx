import * as React from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PesoInputProps = React.ComponentProps<typeof Input> & {
  containerClassName?: string;
};

function PesoInput({ className, containerClassName, ...props }: PesoInputProps) {
  return (
    <div className={cn("relative", containerClassName)}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
      >
        ₱
      </span>
      <Input
        type="text"
        inputMode="decimal"
        className={cn("h-11 pl-7 tabular-nums", className)}
        {...props}
      />
    </div>
  );
}

export { PesoInput };
