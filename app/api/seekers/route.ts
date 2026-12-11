import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { SeekerDuplicateError, seekerService } from "@/services/seeker.service";

/** GET /api/seekers – list seeker records owned by current user (or all if ADMIN) */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const seekers =
      user.role === "ADMIN"
        ? await seekerService.listSeekers(user)
        : await seekerService.listOwnSeekers(user);
    return NextResponse.json({ seekers }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** POST /api/seekers – shared add-profile creation endpoint for ADMIN and MATCH_SEEKER */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    // Only extract explicit form fields; role and ownership come strictly from server session
    const seeker = await seekerService.createSeeker(user, {
      profileType: body?.profileType as "BRIDE" | "GROOM",
      firstName: body?.firstName as string,
      surname: body?.surname as string,
      dateOfBirth: body?.dateOfBirth as string,
      timeOfBirth: body?.timeOfBirth as string,
      seekerEmail: body?.seekerEmail as string | undefined,
    });

    return NextResponse.json({ seeker }, { status: 201 });
  } catch (error) {
    if (error instanceof SeekerDuplicateError) {
      return NextResponse.json(error.payload, { status: 409 });
    }
    const err = error as Error & { status?: number; fieldErrors?: Record<string, string> };
    const status = err.status || 500;
    return NextResponse.json(
      {
        error: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      },
      { status }
    );
  }
}
