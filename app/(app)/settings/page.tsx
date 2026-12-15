import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { SettingsView } from "@/components/views/SettingsView";
import { allStatuses } from "@/lib/integrations/status";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  await connection();
  const voice = process.env.ELEVENLABS_VOICE_ID?.trim();
  const voicePreview = voice ? `${voice.slice(0, 4)}…${voice.slice(-3)}` : null;
  return <SettingsView statuses={allStatuses()} voicePreview={voicePreview} />;
}
