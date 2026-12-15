import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { MeetingsView } from "@/components/views/MeetingsView";
import { getCalendar } from "@/lib/integrations/calendar";

export default function MeetingsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MeetingsContent />
    </Suspense>
  );
}

async function MeetingsContent() {
  await connection();
  const cal = await getCalendar();
  const now = new Date();
  const startOfDay = new Date(now.getTime() - 12 * 3600000);
  const events = await cal.listEvents({ from: startOfDay, to: new Date(now.getTime() + 14 * 86400000) });
  return <MeetingsView events={events} mode={cal.mode} />;
}
