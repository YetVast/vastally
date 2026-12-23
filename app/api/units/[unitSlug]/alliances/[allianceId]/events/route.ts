import { NextRequest } from "next/server";
import { handleAllianceEventsGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; allianceId: string }> }
) {
  const { unitSlug, allianceId } = await params;
  return handleAllianceEventsGet(unitSlug, allianceId);
}
