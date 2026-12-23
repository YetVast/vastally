import { NextRequest } from "next/server";
import { handleMatchesGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleMatchesGet(request, unitSlug);
}
