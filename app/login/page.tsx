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
      {/* Warm sunlit coral & violet ambient wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 85% 55% at 30% 0%, color-mix(in srgb, #ff5f3d 20%, transparent), transparent 65%), radial-gradient(ellipse 70% 50% at 80% 100%, color-mix(in srgb, #8b5cf6 15%, transparent), transparent 65%)",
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
