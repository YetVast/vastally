import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { assertSafeTestDataEnvironment } from "@/lib/test-data/environment";
import { SeekerSubmissionStatus } from "@/types/seeker";

/** GET /api/admin/seeker-submissions – list all seeker submissions (admin only) */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get("status") as SeekerSubmissionStatus | null;
    const includeTest = searchParams.get("includeTest") === "true";

    const submissions = await seekerSubmissionService.listAllSubmissions(
      user,
      status || undefined,
      includeTest
    );

    return NextResponse.json({ submissions }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** POST /api/admin/seeker-submissions – review (approve/reject) a seeker submission */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await request.json();
    const { submissionId, action, remarks } = body;

    if (!submissionId || !action) {
      return NextResponse.json(
        { error: "submissionId and action are required." },
        { status: 400 }
      );
    }

    const updated = await seekerSubmissionService.reviewSubmission(submissionId, user, {
      action,
      remarks,
    });

    return NextResponse.json({ submission: updated }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** DELETE /api/admin/seeker-submissions – clean up test submissions */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    assertSafeTestDataEnvironment();
    await seekerSubmissionService.cleanupTestSubmissions(user);
    return NextResponse.json({ message: "Test submissions deleted." }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
