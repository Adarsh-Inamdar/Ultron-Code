import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  askDocument,
  deleteDocument,
  documentAnswerToNote,
  listDocuments,
  summariseDocument,
  uploadDocument,
} from "@/lib/integrations/documents";
import { logAction } from "@/lib/integrations/memory";
import { runRegisteredTool } from "@/lib/tools/registry";

const ALLOWED_MIME = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "image/png",
  "image/jpeg",
]);

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const documents = await listDocuments();
  return NextResponse.json({ documents });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing file upload" }, { status: 400 });
    }
    const extAllowed = /\.(pdf|txt|md|png|jpe?g)$/i.test(file.name);
    if (!ALLOWED_MIME.has(file.type) && !extAllowed) {
      return NextResponse.json({ error: "Unsupported file type. Use PDF, TXT, MD, PNG, or JPG." }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    try {
      const doc = await uploadDocument({
        name: file.name,
        mime: file.type || (file.name.endsWith(".pdf") ? "application/pdf" : "text/plain"),
        buffer,
      });
      await logAction("upload_document", { name: doc.name, sizeBytes: doc.sizeBytes }, "Document uploaded");
      return NextResponse.json({ document: doc });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Upload failed" }, { status: 400 });
    }
  }

  const parsed = z
    .object({
      action: z.enum(["ask", "summarise", "to_note"]),
      id: z.string().min(1),
      question: z.string().optional(),
      style: z.string().optional(),
      answerText: z.string().optional(),
    })
    .safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid document action" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "ask") {
    if (!d.question?.trim()) return NextResponse.json({ error: "Question is required" }, { status: 400 });
    const res = await askDocument(d.id, d.question.trim());
    await logAction("ask_document", { docId: d.id }, "Answered document question");
    return NextResponse.json(res);
  }

  if (d.action === "summarise") {
    const res = await summariseDocument(d.id, d.style);
    await logAction("summarise_document", { docId: d.id, style: d.style }, "Document summarised");
    return NextResponse.json(res);
  }

  if (!d.answerText?.trim()) return NextResponse.json({ error: "Missing answerText" }, { status: 400 });
  const note = await documentAnswerToNote(d.id, d.answerText.trim());
  return NextResponse.json({ note });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const approveNow = url.searchParams.get("approve") === "true";
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  if (approveNow) {
    const ok = await deleteDocument(id);
    return NextResponse.json({ deleted: ok });
  }
  const res = await runRegisteredTool("delete_document", { id }, auth);
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
