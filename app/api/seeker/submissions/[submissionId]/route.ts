import { NextRequest } from "next/server";
import { handleSeekerSubmissionByIdGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const { submissionId } = await params;
  return handleSeekerSubmissionByIdGet(null, submissionId);
}
