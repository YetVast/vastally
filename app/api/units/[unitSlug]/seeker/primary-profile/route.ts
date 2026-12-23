import { NextRequest } from "next/server";
import { handlePrimaryProfilePatch } from "@/lib/api/seeker-experience-handlers";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handlePrimaryProfilePatch(request, unitSlug);
}
