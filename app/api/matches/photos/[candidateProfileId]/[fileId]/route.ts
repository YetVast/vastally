import { NextRequest } from "next/server";
import { handleMatchPhotoGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ candidateProfileId: string; fileId: string }> }
) {
  const { candidateProfileId, fileId } = await params;
  return handleMatchPhotoGet(request, null, candidateProfileId, fileId);
}
