import { NextRequest } from "next/server";
import { handleSharedProfileNotePost } from "@/lib/api/seeker-experience-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleSharedProfileNotePost(request, null, profileId);
}
