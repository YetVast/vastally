import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerService } from "@/services/seeker.service";

/** GET /api/admin/seekers – list all seeker records (admin only) */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const seekers = await seekerService.listSeekers(user);
    return NextResponse.json({ seekers }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
