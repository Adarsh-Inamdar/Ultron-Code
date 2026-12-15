import { requireApiAuth } from "@/lib/auth-guard";
import { exportNotesMarkdownZip } from "@/lib/integrations/notes";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const zip = await exportNotesMarkdownZip();
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="ultron-notes-${new Date().toISOString().slice(0, 10)}.zip"`,
    },
  });
}
