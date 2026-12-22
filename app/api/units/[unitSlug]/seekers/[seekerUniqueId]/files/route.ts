import { NextRequest } from "next/server";
import { handleSeekerFilesGet, handleSeekerFilesPost } from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerFilesGet(request, unitSlug, seekerUniqueId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerFilesPost(request, unitSlug, seekerUniqueId);
}
