import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";

/** GET /api/seeker/submissions/[submissionId] – get a submission by ID */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ submissionId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const { submissionId } = await params;
    const submission = await seekerSubmissionService.getSubmissionById(submissionId, user);
    return NextResponse.json({ submission }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
