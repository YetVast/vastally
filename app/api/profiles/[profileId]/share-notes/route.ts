import { NextRequest } from "next/server";
import { handleAnonymousShareNotePost } from "@/lib/api/profile-share-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleAnonymousShareNotePost(request, null, profileId);
}
