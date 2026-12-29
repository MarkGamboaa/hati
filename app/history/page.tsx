import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { HistoryView } from "@/components/history-view";
import { PageSkeleton } from "@/components/page-skeleton";
import { currentCycle } from "@/lib/cycle";
import { getPaymentHistory } from "@/lib/data";

export const metadata: Metadata = {
  title: "Payment History",
};

async function HistoryContent() {
  const data = await getPaymentHistory();

  return (
    <AppShell cycle={currentCycle()} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <HistoryView
        viewer={data.viewer}
        members={data.members}
        settlements={data.settlements}
      />
    </AppShell>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HistoryContent />
    </Suspense>
  );
}
