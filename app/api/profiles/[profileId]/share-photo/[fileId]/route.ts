import { NextRequest } from "next/server";
import { handleAnonymousSharePhotoGet } from "@/lib/api/profile-share-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string; fileId: string }> }
) {
  const { profileId, fileId } = await params;
  return handleAnonymousSharePhotoGet(request, null, profileId, fileId);
}
