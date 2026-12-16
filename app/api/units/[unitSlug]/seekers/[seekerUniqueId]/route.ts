import { NextRequest } from "next/server";
import { handleSeekerByIdGet, handleSeekerByIdPut } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerByIdGet(unitSlug, seekerUniqueId);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerByIdPut(request, unitSlug, seekerUniqueId);
}
