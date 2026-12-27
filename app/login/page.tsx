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
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 90% 55% at 50% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent 65%), radial-gradient(ellipse 70% 50% at 50% 100%, color-mix(in srgb, var(--positive) 11%, transparent), transparent 65%)",
        }}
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
