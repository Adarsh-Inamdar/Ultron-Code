import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  listAutomationRuns,
  listAutomations,
  parseAutomationFromText,
  runAutomation,
  saveAutomation,
  toggleAutomationByNameOrId,
} from "@/lib/integrations/automations";
import type { AutomationOutput, AutomationStep, AutomationTrigger } from "@/lib/types";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const [automations, runs] = await Promise.all([listAutomations(), listAutomationRuns(30)]);
  return NextResponse.json({ automations, runs });
}

const PostSchema = z.object({
  action: z.enum(["parse", "create", "run_now"]),
  description: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  enabled: z.boolean().optional(),
  trigger: z.record(z.string(), z.unknown()).optional(),
  steps: z.array(z.record(z.string(), z.unknown())).optional(),
  output: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid automation request" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "parse") {
    if (!d.description?.trim()) return NextResponse.json({ error: "Description is required" }, { status: 400 });
    const draft = await parseAutomationFromText(d.description.trim());
    return NextResponse.json({ draft });
  }

  if (d.action === "run_now") {
    if (!d.id) return NextResponse.json({ error: "Missing automation id" }, { status: 400 });
    const list = await listAutomations();
    const target = list.find((a) => a.id === d.id);
    if (!target) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    const run = await runAutomation(target);
    return NextResponse.json({ run });
  }

  if (!d.name || !d.trigger || !d.steps) {
    return NextResponse.json({ error: "Missing automation fields" }, { status: 400 });
  }

  const created = await saveAutomation({
    name: d.name,
    enabled: d.enabled ?? true,
    trigger: d.trigger as unknown as AutomationTrigger,
    steps: d.steps as unknown as AutomationStep[],
    output: (d.output ?? {}) as unknown as AutomationOutput,
  });
  return NextResponse.json({ automation: created });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = z.object({ id: z.string().min(1), enabled: z.boolean() }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid toggle payload" }, { status: 400 });

  const updated = await toggleAutomationByNameOrId(parsed.data.id, parsed.data.enabled);
  if (!updated) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  return NextResponse.json({ automation: updated });
}
