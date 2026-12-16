import { NextRequest } from "next/server";
import { handleAdminModerationPost } from "@/lib/api/unit-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminModerationPost(request, unitSlug);
}
