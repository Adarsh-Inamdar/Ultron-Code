import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { NotesView } from "@/components/views/NotesView";
import { isGeminiConfigured } from "@/lib/integrations/gemini";
import { listNotes } from "@/lib/integrations/notes";

export default function NotesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NotesContent />
    </Suspense>
  );
}

async function NotesContent() {
  await connection();
  const notes = await listNotes({ limit: 100 });
  return <NotesView initialNotes={notes} mode={isGeminiConfigured() ? "live" : "demo"} />;
}
