import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { InstallmentsView } from "@/components/installments-view";
import { PageSkeleton } from "@/components/page-skeleton";
import { resolveCycleParam } from "@/lib/cycle";
import { getInstallments } from "@/lib/data";

export const metadata: Metadata = {
  title: "Installments",
};

type Props = {
  searchParams: Promise<{ m?: string | string[] }>;
};

async function InstallmentsContent({ searchParams }: Props) {
  const sp = await searchParams;
  const cycle = resolveCycleParam(sp.m);
  const data = await getInstallments();

  return (
    <AppShell cycle={cycle} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <InstallmentsView
        cycle={cycle}
        viewer={data.viewer}
        members={data.members}
        accounts={data.accounts}
        plans={data.plans}
        slices={data.slices}
      />
    </AppShell>
  );
}

export default function InstallmentsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InstallmentsContent {...props} />
    </Suspense>
  );
}
