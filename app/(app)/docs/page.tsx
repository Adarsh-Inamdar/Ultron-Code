import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { DocsView } from "@/components/views/DocsView";
import { listDocuments } from "@/lib/integrations/documents";
import { isGeminiConfigured } from "@/lib/integrations/gemini";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function DocsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DocsContent />
    </Suspense>
  );
}

async function DocsContent() {
  await connection();
  const docs = await listDocuments();
  return <DocsView initialDocs={docs} mode={isGeminiConfigured() ? "live" : "demo"} supabaseLive={isSupabaseConfigured()} />;
}
