import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginCard } from "./login-card";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <Suspense fallback={<div className="h-64 w-full max-w-sm animate-pulse rounded-2xl bg-muted/60" />}>
        <LoginCard />
      </Suspense>
    </main>
  );
}
