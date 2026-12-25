import { NextRequest } from "next/server";
import { handleAnonymousSharePhotoGet } from "@/lib/api/profile-share-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  {
    params,
  }: { params: Promise<{ unitSlug: string; profileId: string; fileId: string }> }
) {
  const { unitSlug, profileId, fileId } = await params;
  return handleAnonymousSharePhotoGet(request, unitSlug, profileId, fileId);
}
