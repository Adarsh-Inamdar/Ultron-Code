import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { getCalls } from "@/lib/integrations/calls";
import { runRegisteredTool } from "@/lib/tools/registry";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const adapter = getCalls();
  const [log, live] = await Promise.all([adapter.getCallLog(), adapter.getLiveCall()]);
  return NextResponse.json({ mode: adapter.mode, log, live });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const body = z.object({ to: z.string().min(3), callerName: z.string().optional(), approveNow: z.boolean().optional() }).parse(await req.json());
  const res = await runRegisteredTool(
    "call_back",
    { to: body.to, callerName: body.callerName },
    { ...auth, allowApprovalBypass: body.approveNow },
  );
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
