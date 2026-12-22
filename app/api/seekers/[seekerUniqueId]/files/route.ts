import { NextRequest } from "next/server";
import { handleSeekerFilesGet, handleSeekerFilesPost } from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerFilesGet(request, null, seekerUniqueId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerFilesPost(request, null, seekerUniqueId);
}
