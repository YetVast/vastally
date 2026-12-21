import { NextRequest } from "next/server";
import {
  handleSeekerSubmissionByIdGet,
  handleSeekerSubmissionDelete,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const { submissionId } = await params;
  return handleSeekerSubmissionByIdGet(null, submissionId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const { submissionId } = await params;
  return handleSeekerSubmissionDelete(request, null, submissionId);
}
