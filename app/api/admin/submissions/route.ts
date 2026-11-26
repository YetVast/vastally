import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { submissionService } from "@/services/submission.service";
import { SubmissionStatus } from "@/types/submission";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get("status") as SubmissionStatus | null;
    const submissions = await submissionService.listAllSubmissions(user, status || undefined);
    return NextResponse.json({ submissions }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { submissionId, action, remarks } = body;

    if (!submissionId || !action) {
      return NextResponse.json(
        { error: "submissionId and action are required." },
        { status: 400 }
      );
    }

    const updated = await submissionService.reviewSubmission(submissionId, user, {
      action,
      remarks,
    });

    return NextResponse.json({ submission: updated }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
