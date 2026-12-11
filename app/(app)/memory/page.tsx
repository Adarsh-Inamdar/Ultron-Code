import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { MemoryView } from "@/components/views/MemoryView";
import { getMemoryMode, listMemories } from "@/lib/integrations/memory";

export default function MemoryPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MemoryContent />
    </Suspense>
  );
}

async function MemoryContent() {
  await connection();
  const memories = await listMemories();
  return <MemoryView initialMemories={memories} mode={getMemoryMode()} />;
}
