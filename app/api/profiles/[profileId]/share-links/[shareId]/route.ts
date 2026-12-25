import { NextRequest } from "next/server";
import { handleShareLinkByIdDelete } from "@/lib/api/profile-share-handlers";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string; shareId: string }> }
) {
  const { profileId, shareId } = await params;
  return handleShareLinkByIdDelete(request, null, profileId, shareId);
}
