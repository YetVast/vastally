import { NextRequest } from "next/server";
import {
  handleAllianceCommentByIdDelete,
  handleAllianceCommentByIdPatch,
} from "@/lib/api/seeker-experience-handlers";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ allianceId: string; entryId: string }> }
) {
  const { allianceId, entryId } = await params;
  return handleAllianceCommentByIdPatch(request, null, allianceId, entryId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ allianceId: string; entryId: string }> }
) {
  const { allianceId, entryId } = await params;
  return handleAllianceCommentByIdDelete(request, null, allianceId, entryId);
}
