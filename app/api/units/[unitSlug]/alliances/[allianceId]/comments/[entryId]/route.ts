import { NextRequest } from "next/server";
import {
  handleAllianceCommentByIdDelete,
  handleAllianceCommentByIdPatch,
} from "@/lib/api/seeker-experience-handlers";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; allianceId: string; entryId: string }> }
) {
  const { unitSlug, allianceId, entryId } = await params;
  return handleAllianceCommentByIdPatch(request, unitSlug, allianceId, entryId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; allianceId: string; entryId: string }> }
) {
  const { unitSlug, allianceId, entryId } = await params;
  return handleAllianceCommentByIdDelete(request, unitSlug, allianceId, entryId);
}
