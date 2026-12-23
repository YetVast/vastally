import { NextRequest } from "next/server";
import {
  handleAllianceCommentsGet,
  handleAllianceCommentsPost,
} from "@/lib/api/seeker-experience-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ allianceId: string }> }
) {
  const { allianceId } = await params;
  return handleAllianceCommentsGet(null, allianceId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ allianceId: string }> }
) {
  const { allianceId } = await params;
  return handleAllianceCommentsPost(request, null, allianceId);
}
