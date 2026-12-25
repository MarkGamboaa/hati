"use client";

import { createContext, useCallback, useContext, useState, useTransition, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

type PendingTarget = {
  pathname: string;
  cycle: string | null;
};

type NavContextValue = {
  isPending: boolean;
  activeTarget: PendingTarget | null;
  isRouteChange: boolean;
  isMonthChange: boolean;
  navigate: (href: string) => void;
};

const NavContext = createContext<NavContextValue>({
  isPending: false,
  activeTarget: null,
  isRouteChange: false,
  isMonthChange: false,
  navigate: () => {},
});

export function NavigationProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [pendingTarget, setPendingTarget] = useState<PendingTarget | null>(null);

  const navigate = useCallback(
    (href: string) => {
      const url = new URL(href, "http://hati.local");
      setPendingTarget({
        pathname: url.pathname,
        cycle: url.searchParams.get("m"),
      });
      startTransition(() => {
        router.push(href);
      });
    },
    [router],
  );

  const activeTarget = isPending ? pendingTarget : null;
  const isRouteChange = activeTarget !== null && activeTarget.pathname !== pathname;
  const isMonthChange = activeTarget !== null && activeTarget.pathname === pathname;

  return (
    <NavContext.Provider value={{ isPending, activeTarget, isRouteChange, isMonthChange, navigate }}>
      {isPending && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-primary/15"
        >
          <div className="h-full w-2/5 rounded-full bg-primary animate-[nav-progress_1s_ease-in-out_infinite]" />
        </div>
      )}
      {children}
    </NavContext.Provider>
  );
}

export function useNavTransition() {
  return useContext(NavContext);
}

export function NavLink({ href, onClick, ...props }: ComponentProps<typeof Link>) {
  const { navigate } = useNavTransition();
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (typeof href !== "string") return;
    e.preventDefault();
    navigate(href);
  };
  return <Link href={href} prefetch={true} onClick={handleClick} {...props} />;
}
