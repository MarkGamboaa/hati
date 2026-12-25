import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { HomeDashboard } from "@/components/home-dashboard";
import { PageSkeleton } from "@/components/page-skeleton";
import { resolveCycleParam } from "@/lib/cycle";
import { getCycleData } from "@/lib/data";

type Props = {
  searchParams: Promise<{ m?: string | string[] }>;
};

async function HomeContent({ searchParams }: Props) {
  const sp = await searchParams;
  const cycle = resolveCycleParam(sp.m);
  const data = await getCycleData(cycle);

  return (
    <AppShell cycle={cycle} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <HomeDashboard
        cycle={cycle}
        household={data.household}
        viewer={data.viewer}
        members={data.members}
        accounts={data.accounts}
        expenses={data.expenses}
        settlements={data.settlements}
      />
    </AppShell>
  );
}

export default function HomePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HomeContent {...props} />
    </Suspense>
  );
}
