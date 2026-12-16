import { NextRequest } from "next/server";
import { handleSubmissionByIdGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const { submissionId } = await params;
  return handleSubmissionByIdGet(null, submissionId);
}
