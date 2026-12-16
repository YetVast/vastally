import { NextRequest } from "next/server";
import { handleSeekerByIdGet, handleSeekerByIdPut } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerByIdGet(null, seekerUniqueId);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerByIdPut(request, null, seekerUniqueId);
}
