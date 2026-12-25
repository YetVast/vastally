import { NextRequest } from "next/server";
import { handleShareLinkByIdDelete } from "@/lib/api/profile-share-handlers";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string; shareId: string }> }
) {
  const { unitSlug, profileId, shareId } = await params;
  return handleShareLinkByIdDelete(request, unitSlug, profileId, shareId);
}
