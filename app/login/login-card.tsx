"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function LoginCard() {
  const params = useSearchParams();
  const error = params.get("error");
  const [loading, setLoading] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const signInWithGoogle = async () => {
    setLoading(true);
    setClientError(null);
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (authError) {
        setClientError(authError.message);
        setLoading(false);
      }
    } catch (e) {
      setClientError(e instanceof Error ? e.message : "Unable to start Google sign-in.");
      setLoading(false);
    }
  };

  const errorMessage =
    clientError ??
    (error === "not_invited"
      ? "That Google account isn't invited to this household yet. Ask the household owner to add your email in Settings."
      : error === "oauth"
        ? "Google sign-in didn't finish. Please try again."
        : null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: "easeOut" }}
      className="w-full max-w-sm space-y-8"
    >
      <div className="space-y-3 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-foreground text-background shadow-sm">
          <svg viewBox="0 0 32 32" className="size-7" fill="none" aria-hidden="true">
            <rect x="4" y="6" width="10.5" height="20" rx="3" fill="currentColor" />
            <rect x="17.5" y="6" width="10.5" height="20" rx="3" fill="currentColor" opacity="0.45" />
          </svg>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Hati</h1>
        <p className="text-sm text-muted-foreground">Simple shared bills &amp; installments for home</p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-negative/25 bg-negative-subtle px-4 py-3 text-sm leading-relaxed text-negative"
        >
          {errorMessage}
        </div>
      )}

      <Button
        type="button"
        size="lg"
        onClick={signInWithGoogle}
        disabled={loading}
        className="h-12 w-full rounded-xl text-base font-medium shadow-xs"
      >
        <svg className="size-5" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.92 2.29-1.96 2.99v2.48h3.17c1.86-1.71 2.93-4.23 2.93-7.21 0-.4-.04-.79-.23-1.18Z"
          />
          <path
            fill="currentColor"
            opacity="0.75"
            d="M12.17 21.5c2.65 0 4.88-.88 6.5-2.38l-3.17-2.48c-.88.59-2 .94-3.33.94-2.56 0-4.73-1.73-5.51-4.05H3.39v2.55a9.83 9.83 0 0 0 8.78 5.42Z"
          />
          <path
            fill="currentColor"
            opacity="0.6"
            d="M6.66 13.53a5.9 5.9 0 0 1 0-3.78V7.2H3.39a9.84 9.84 0 0 0 0 8.88l3.27-2.55Z"
          />
          <path
            fill="currentColor"
            opacity="0.85"
            d="M12.17 5.7c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 2.77 14.82 1.8 12.17 1.8a9.83 9.83 0 0 0-8.78 5.4l3.27 2.55c.78-2.32 2.95-4.05 5.51-4.05Z"
          />
        </svg>
        <span>{loading ? "Opening Google…" : "Continue with Google"}</span>
      </Button>

      <p className="text-center text-xs text-muted-foreground">Invite-only for household members.</p>
    </motion.div>
  );
}
