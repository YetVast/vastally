import { NextRequest } from "next/server";
import { handleAdminUnifiedProfileStatusPatch } from "@/lib/api/unit-handlers";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleAdminUnifiedProfileStatusPatch(request, null, profileId);
}
