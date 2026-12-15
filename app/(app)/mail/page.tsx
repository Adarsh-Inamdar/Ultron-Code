import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { MailView } from "@/components/views/MailView";
import { inboxSummary } from "@/lib/integrations/gmail";

export default function MailPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MailContent />
    </Suspense>
  );
}

async function MailContent() {
  await connection();
  const data = await inboxSummary({ max: 20 });
  return <MailView initialThreads={data.threads} mode={data.mode} needsConnect={data.needsConnect} />;
}
