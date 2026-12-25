import { NextRequest } from "next/server";
import { handleAnonymousShareNotePost } from "@/lib/api/profile-share-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleAnonymousShareNotePost(request, unitSlug, profileId);
}
