import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { getYouTube } from "@/lib/integrations/youtube";
import { runRegisteredTool } from "@/lib/tools/registry";

export async function GET(_req: Request, { params }: { params: Promise<{ action: string }> }) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { action } = await params;
  const yt = await getYouTube(auth);
  const overview = await yt.getOverview();

  if (action === "channel") return NextResponse.json({ mode: yt.mode, channel: overview.channel, monetization: overview.monetization });
  if (action === "analytics") return NextResponse.json({ mode: yt.mode, daily: overview.daily });
  if (action === "videos") return NextResponse.json({ mode: yt.mode, videos: overview.videos });
  if (action === "comments") return NextResponse.json({ mode: yt.mode, comments: overview.comments });
  if (action === "overview") return NextResponse.json({ mode: yt.mode, overview });
  return NextResponse.json({ error: "Unknown YouTube action" }, { status: 404 });
}

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { action } = await params;

  if (action === "ideas") {
    const body = z.object({ topic: z.string().optional() }).parse(await req.json().catch(() => ({})));
    const res = await runRegisteredTool("generate_video_ideas", body, auth);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "script") {
    const body = z.object({ idea: z.string().min(1), length: z.enum(["short", "long"]).default("long") }).parse(await req.json());
    const res = await runRegisteredTool("write_script", body, auth);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "comments") {
    const body = z.object({ commentId: z.string().min(1), text: z.string().min(1), approveNow: z.boolean().optional() }).parse(await req.json());
    const res = await runRegisteredTool("post_comment_reply", { commentId: body.commentId, text: body.text }, { ...auth, allowApprovalBypass: body.approveNow });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "upload") {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const title = String(form.get("title") || "").trim();
      const description = String(form.get("description") || "");
      const tags = String(form.get("tags") || "").split(",").map((t) => t.trim()).filter(Boolean);
      const publishAt = String(form.get("publishAt") || "") || undefined;
      const privacy = (String(form.get("privacy") || "private") as "public" | "unlisted" | "private");
      const file = form.get("file");
      const fileBuffer = file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : undefined;
      const yt = await getYouTube(auth);
      const out = await yt.scheduleUpload({
        title,
        description,
        tags,
        publishAt,
        privacy,
        fileBuffer,
        mimeType: file instanceof Blob ? file.type : undefined,
      });
      return NextResponse.json(out, { status: out.ok ? 200 : 400 });
    }
    const body = await req.json();
    const res = await runRegisteredTool("schedule_upload", body, auth);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  return NextResponse.json({ error: "Unknown YouTube POST action" }, { status: 404 });
}
