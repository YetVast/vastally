import { NextRequest } from "next/server";
import { handleSeekerProfilesGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleSeekerProfilesGet(unitSlug);
}
