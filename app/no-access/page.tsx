import type { Metadata } from "next";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Not invited",
};

export default function NoAccessPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm space-y-5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">No household linked</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your Google account is signed in, but it isn&apos;t connected to a household in Hati yet. Ask the household
          owner to invite your email in Settings, then sign in again.
        </p>
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="outline" size="lg" className="w-full">
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
