import { Suspense } from "react";
import type { Metadata } from "next";
import { ThemeQuickToggle } from "@/components/theme-provider";
import { LoginCard } from "./login-card";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-6 py-12">
      {/* Subtle ₱1,000 royal blue & emerald ambient wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_90%_55%_at_50%_0%,rgba(29,95,214,0.18),transparent_65%),radial-gradient(ellipse_70%_50%_at_50%_100%,rgba(16,185,129,0.10),transparent_65%)] dark:bg-[radial-gradient(ellipse_90%_55%_at_50%_0%,rgba(59,130,246,0.22),transparent_65%),radial-gradient(ellipse_70%_50%_at_50%_100%,rgba(16,185,129,0.12),transparent_65%)]"
      />

      <div className="absolute top-4 left-4 z-10">
        <ThemeQuickToggle />
      </div>

      <div className="relative z-10 w-full max-w-xs">
        <Suspense fallback={<div className="h-44 w-full animate-pulse rounded-2xl bg-muted/60" />}>
          <LoginCard />
        </Suspense>
      </div>
    </main>
  );
}
