"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

const THRESHOLD = 58;
const MAX_PULL = 86;

/**
 * Native-feeling pull-to-refresh for iOS Safari & Android standalone PWAs.
 * Only triggers when scrolled to the top and no bottom drawer is open.
 */
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const startY = useRef<number | null>(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      // Don't hijack drags inside open drawers or dialogs.
      if (document.querySelector('[data-slot="drawer-content"], [role="dialog"]')) return;
      startY.current = e.touches[0].clientY;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startY.current === null || refreshingRef.current) return;
      const dy = e.touches[0].clientY - startY.current;
      if (dy <= 0) {
        if (pullRef.current > 0) {
          pullRef.current = 0;
          setPull(0);
        }
        return;
      }
      if (window.scrollY > 0) {
        startY.current = null;
        return;
      }
      // Smooth rubber-band damping
      const damped = Math.min(MAX_PULL, Math.round(dy * 0.45));
      pullRef.current = damped;
      setDragging(true);
      setPull(damped);
    };

    const onTouchEnd = () => {
      if (startY.current === null) return;
      startY.current = null;
      setDragging(false);
      if (pullRef.current >= THRESHOLD && !refreshingRef.current) {
        refreshingRef.current = true;
        setRefreshing(true);
        setPull(52);
        router.refresh();
        window.setTimeout(() => {
          refreshingRef.current = false;
          pullRef.current = 0;
          setRefreshing(false);
          setPull(0);
        }, 650);
      } else {
        pullRef.current = 0;
        setPull(0);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [router]);

  const visible = pull > 6 || refreshing;
  const ready = pull >= THRESHOLD;
  const progress = Math.min(1, pull / THRESHOLD);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center md:hidden"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        transform: `translateY(${visible ? Math.max(10, pull - 28) : -48}px)`,
        opacity: visible ? Math.min(1, progress + 0.15) : 0,
        transition: dragging ? "none" : "transform 200ms ease, opacity 180ms ease",
      }}
    >
      <div
        className={cn(
          "flex size-9 items-center justify-center rounded-full border border-border bg-card shadow-md",
          (ready || refreshing) && "border-primary/40 text-primary",
        )}
      >
        <RefreshCw
          className={cn("size-4", refreshing && "animate-spin")}
          style={!refreshing ? { transform: `rotate(${Math.round(progress * 220)}deg)` } : undefined}
        />
      </div>
    </div>
  );
}
