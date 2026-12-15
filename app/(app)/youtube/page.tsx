import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { YouTubeView } from "@/components/views/youtube/YouTubeView";
import { getYouTube } from "@/lib/integrations/youtube";

export default function YouTubePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <YouTubeContent />
    </Suspense>
  );
}

async function YouTubeContent() {
  await connection();
  const yt = await getYouTube();
  const data = await yt.getOverview();
  return <YouTubeView data={data} mode={yt.mode} />;
}
