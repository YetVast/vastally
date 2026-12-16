import { NextRequest } from "next/server";
import { handleSeekerSubmissionByIdGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; submissionId: string }> }
) {
  const { unitSlug, submissionId } = await params;
  return handleSeekerSubmissionByIdGet(unitSlug, submissionId);
}
