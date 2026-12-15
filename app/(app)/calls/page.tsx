import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { CallsView } from "@/components/views/CallsView";
import { getCalls } from "@/lib/integrations/calls";

export default function CallsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CallsContent />
    </Suspense>
  );
}

async function CallsContent() {
  await connection();
  const calls = getCalls();
  const [log, live] = await Promise.all([calls.getCallLog(), calls.getLiveCall()]);
  return <CallsView log={log} live={live} mode={calls.mode} />;
}
