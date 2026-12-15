import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { AutomationsView } from "@/components/views/AutomationsView";
import { listAutomationRuns, listAutomations } from "@/lib/integrations/automations";
import { isGeminiConfigured } from "@/lib/integrations/gemini";

export default function AutomationsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AutomationsContent />
    </Suspense>
  );
}

async function AutomationsContent() {
  await connection();
  const [rules, runs] = await Promise.all([listAutomations(), listAutomationRuns(20)]);
  return <AutomationsView initialRules={rules} initialRuns={runs} mode={isGeminiConfigured() ? "live" : "demo"} />;
}
