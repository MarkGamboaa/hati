import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { PageSkeleton } from "@/components/page-skeleton";
import { ProfileView } from "@/components/profile-view";
import { currentCycle } from "@/lib/cycle";
import { getHouseholdBase } from "@/lib/data";

export const metadata: Metadata = {
  title: "Profile",
};

async function ProfileContent() {
  const data = await getHouseholdBase();

  return (
    <AppShell cycle={currentCycle()} viewer={data.viewer} members={data.members} accounts={data.accounts}>
      <ProfileView viewer={data.viewer} />
    </AppShell>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProfileContent />
    </Suspense>
  );
}
