import { NextResponse, type NextRequest } from "next/server";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { currentCycle, todayParts } from "@/lib/cycle";
import { supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * Daily Vercel Cron (3:00 AM UTC / 11:00 AM Manila):
 * 1. Keeps the Supabase free tier awake via `keepalive()`.
 * 2. On the 1st of each month (Manila time), auto-generates active recurring
 *    bills and allowances for the new month. Pass `?force=1` to run manually.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const supabase = createSupabase(supabaseUrl(), supabaseKey(), { auth: { persistSession: false } });
  const { data: at, error } = await supabase.rpc("keepalive");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const force = request.nextUrl.searchParams.get("force") === "1";
  const isFirst = todayParts().day === 1;
  let generated: number | null = null;

  if (isFirst || force) {
    const { data: created, error: genErr } = await supabase.rpc("auto_generate_recurring_bills");
    if (genErr) return NextResponse.json({ ok: false, at, error: genErr.message }, { status: 500 });
    generated = typeof created === "number" ? created : 0;
  }

  return NextResponse.json({
    ok: true,
    at,
    cycle: currentCycle(),
    generated,
  });
}
