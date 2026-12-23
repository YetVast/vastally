import { NextRequest } from "next/server";
import { handleAllianceEventsGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ allianceId: string }> }
) {
  const { allianceId } = await params;
  return handleAllianceEventsGet(null, allianceId);
}
