import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Not invited",
};

async function AccountDetail() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  if (!email) return null;
  return (
    <p className="rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
      Signed in as <span className="font-medium text-foreground">{email}</span>
    </p>
  );
}

export default function NoAccessPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm space-y-5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">No household linked</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your Google account is signed in, but it isn&apos;t connected to a household in Hati yet. Ask the household
          owner to invite your email in Settings, then sign in again.
        </p>
        <Suspense fallback={null}>
          <AccountDetail />
        </Suspense>
        <div className="flex flex-col gap-2">
          <Button asChild size="lg" className="w-full">
            <Link href="/">Try again</Link>
          </Button>
          <form action="/auth/signout" method="post">
            <Button type="submit" variant="outline" size="lg" className="w-full">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
