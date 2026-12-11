import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { seekerService } from "@/services/seeker.service";
import { StructuredBiodata } from "@/types/biodata";

/** GET /api/seekers/[seekerUniqueId] – get seeker record with strict admin/owner access check */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { seekerUniqueId } = await params;
  try {
    const seeker = await seekerService.getSeekerForEdit(seekerUniqueId, user);
    return NextResponse.json({ seeker }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** PUT /api/seekers/[seekerUniqueId] – update bio-data on seeker record */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { seekerUniqueId } = await params;
  let body: { biodata?: StructuredBiodata };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body?.biodata) {
    return NextResponse.json({ error: "biodata payload is required." }, { status: 400 });
  }

  try {
    const seeker = await seekerService.updateSeekerBiodata(
      seekerUniqueId,
      user,
      body.biodata
    );
    return NextResponse.json({ seeker }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
