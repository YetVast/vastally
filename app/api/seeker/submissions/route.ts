import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";

/** GET /api/seeker/submissions – get own active submission */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const submission = await seekerSubmissionService.getOwnSubmission(user);
    return NextResponse.json({ submission }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** POST /api/seeker/submissions – create a new seeker submission (pre-upload) */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await request.json();
    const { selection, candidateName, isTestSubmission } = body;

    if (!selection || !candidateName) {
      return NextResponse.json(
        { error: "selection and candidateName are required." },
        { status: 400 }
      );
    }

    if (!["LOOKING_FOR_BRIDE", "LOOKING_FOR_GROOM"].includes(selection)) {
      return NextResponse.json({ error: "Invalid selection value." }, { status: 400 });
    }

    // Never trust client-supplied test flag from non-admins
    const allowedTestFlag = user.role === "ADMIN" && Boolean(isTestSubmission);

    const submission = await seekerSubmissionService.createSubmission(user, {
      selection,
      candidateName,
      isTestSubmission: allowedTestFlag,
    });

    return NextResponse.json({ submission }, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
