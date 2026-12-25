import { NextRequest } from "next/server";
import { handleSharedProfileNotePost } from "@/lib/api/seeker-experience-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleSharedProfileNotePost(request, unitSlug, profileId);
}
