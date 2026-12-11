import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { runUltronChat } from "@/lib/chat-engine";
import { checkRateLimit } from "@/lib/security";

const BodySchema = z.object({
  message: z.string().trim().min(1).max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string(),
      }),
    )
    .max(20)
    .optional(),
  longTermMemory: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const rl = checkRateLimit(`chat:${auth.email}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: `Rate limit reached (30/min). Retry in ${rl.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid chat request body" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      };

      const res = await runUltronChat({
        message: body.message,
        history: body.history,
        longTermMemory: body.longTermMemory ?? true,
        ctx: {
          email: auth.email,
          encryptedRefreshToken: auth.encryptedRefreshToken,
          scopes: auth.scopes,
        },
        onDelta(delta) {
          send({ type: "delta", text: delta });
        },
      });

      if (res.error) {
        send({ type: "error", status: res.error.status, message: res.error.message });
      } else {
        send({
          type: "done",
          mode: res.mode,
          reply: res.reply,
          approvals: res.approvals,
          toolsUsed: res.toolsUsed,
        });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
