import { Suspense } from "react";
import { AppShell } from "@/components/ultron/AppShell";
import { PageLoading } from "@/components/ultron/PageLoading";
import { allStatuses } from "@/lib/integrations/status";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const anyLive = allStatuses().some((s) => s.mode === "live");
  return (
    <AppShell anyLive={anyLive}>
      <Suspense fallback={<PageLoading />}>{children}</Suspense>
    </AppShell>
  );
}
