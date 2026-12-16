import { NextRequest } from "next/server";
import { handleSubmissionDocumentGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const { submissionId } = await params;
  return handleSubmissionDocumentGet(null, submissionId);
}
