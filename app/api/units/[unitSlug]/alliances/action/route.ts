import { NextRequest } from "next/server";
import { handleAllianceActionPost } from "@/lib/api/seeker-experience-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAllianceActionPost(request, unitSlug);
}
