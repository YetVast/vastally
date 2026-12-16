import { NextRequest } from "next/server";
import { handleSubmissionDocumentGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; submissionId: string }> }
) {
  const { unitSlug, submissionId } = await params;
  return handleSubmissionDocumentGet(unitSlug, submissionId);
}
