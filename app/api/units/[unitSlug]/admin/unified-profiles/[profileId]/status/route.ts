import { NextRequest } from "next/server";
import { handleAdminUnifiedProfileStatusPatch } from "@/lib/api/unit-handlers";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleAdminUnifiedProfileStatusPatch(request, unitSlug, profileId);
}
