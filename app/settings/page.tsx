import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsView } from "@/components/settings-view";
import { currentCycle } from "@/lib/cycle";
import { getSettingsData } from "@/lib/data";

export const metadata: Metadata = {
  title: "Settings",
};

async function SettingsContent() {
  const data = await getSettingsData();

  return (
    <AppShell cycle={currentCycle()} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <SettingsView
        household={data.household}
        viewer={data.viewer}
        isOwner={data.isOwner}
        members={data.members}
        accounts={data.accounts}
        templates={data.templates}
        invites={data.invites}
      />
    </AppShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SettingsContent />
    </Suspense>
  );
}
