import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { BillsView } from "@/components/bills-view";
import { PageSkeleton } from "@/components/page-skeleton";
import { resolveCycleParam } from "@/lib/cycle";
import { getCycleData } from "@/lib/data";

export const metadata: Metadata = {
  title: "Expenses",
};

type Props = {
  searchParams: Promise<{ m?: string | string[] }>;
};

async function BillsContent({ searchParams }: Props) {
  const sp = await searchParams;
  const cycle = resolveCycleParam(sp.m);
  const data = await getCycleData(cycle, { includeTemplates: true });

  return (
    <AppShell cycle={cycle} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <BillsView
        cycle={cycle}
        viewer={data.viewer}
        members={data.members}
        expenses={data.expenses}
        templates={data.templates}
      />
    </AppShell>
  );
}

export default function BillsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BillsContent {...props} />
    </Suspense>
  );
}
