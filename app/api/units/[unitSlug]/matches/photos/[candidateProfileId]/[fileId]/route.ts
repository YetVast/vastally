import { NextRequest } from "next/server";
import { handleMatchPhotoGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; candidateProfileId: string; fileId: string }> }
) {
  const { unitSlug, candidateProfileId, fileId } = await params;
  return handleMatchPhotoGet(request, unitSlug, candidateProfileId, fileId);
}
