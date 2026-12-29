"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const TONES = [
  "bg-sky-500/12 text-sky-600 dark:text-sky-300",
  "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300",
  "bg-violet-500/12 text-violet-600 dark:text-violet-300",
  "bg-amber-500/12 text-amber-600 dark:text-amber-300",
  "bg-rose-500/12 text-rose-600 dark:text-rose-300",
];

function hashIndex(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % TONES.length;
}

export function MemberAvatar({
  name,
  src,
  className,
}: {
  name: string;
  src?: string | null;
  className?: string;
}) {
  const clean = name.trim();
  const initials = clean.length >= 2 ? clean.slice(0, 2) : clean || "?";
  const tone = TONES[hashIndex(clean.toLowerCase())];
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && failedSrc !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={clean}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(src)}
        className={cn("size-9 shrink-0 rounded-full object-cover ring-1 ring-border", className)}
        draggable={false}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold tracking-tight",
        tone,
        className,
      )}
    >
      {initials}
    </span>
  );
}
