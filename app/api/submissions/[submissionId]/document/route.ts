import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { submissionService } from "@/services/submission.service";
import { getDocumentStorage } from "@/lib/storage";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const { submissionId } = await params;
    // getSubmissionById enforces ownership or ADMIN privilege
    const submission = await submissionService.getSubmissionById(submissionId, user);

    if (!submission.documentStoragePath) {
      return NextResponse.json({ error: "No document stored for this submission" }, { status: 404 });
    }

    const storage = getDocumentStorage();
    const doc = await storage.getDocument(submission.documentStoragePath);

    if (!doc) {
      return NextResponse.json({ error: "Stored document file not found" }, { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", doc.mimeType || "application/octet-stream");
    headers.set("Content-Disposition", `inline; filename="${encodeURIComponent(doc.fileName || "document")}"`);
    headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
    headers.set("X-Content-Type-Options", "nosniff");

    return new NextResponse(doc.buffer, {
      status: 200,
      headers,
    });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
