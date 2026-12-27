import Link from "next/link";
import { HatiLogo } from "@/components/hati-logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <HatiLogo className="mx-auto mb-4 size-12 rounded-xl" />
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">404</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground">Page not found</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          The page you&apos;re looking for doesn&apos;t exist or may have moved.
        </p>
        <Button asChild className="mt-6 w-full">
          <Link href="/">Back to Home</Link>
        </Button>
      </div>
    </main>
  );
}
