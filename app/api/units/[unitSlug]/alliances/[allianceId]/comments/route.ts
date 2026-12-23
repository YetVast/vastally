import { NextRequest } from "next/server";
import {
  handleAllianceCommentsGet,
  handleAllianceCommentsPost,
} from "@/lib/api/seeker-experience-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; allianceId: string }> }
) {
  const { unitSlug, allianceId } = await params;
  return handleAllianceCommentsGet(unitSlug, allianceId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; allianceId: string }> }
) {
  const { unitSlug, allianceId } = await params;
  return handleAllianceCommentsPost(request, unitSlug, allianceId);
}
