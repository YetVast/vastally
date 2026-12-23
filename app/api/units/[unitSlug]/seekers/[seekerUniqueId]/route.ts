import { NextRequest } from "next/server";
import {
  handleSeekerByIdDelete,
  handleSeekerByIdGet,
  handleSeekerByIdPatch,
  handleSeekerByIdPut,
} from "@/lib/api/unit-handlers";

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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerByIdPatch(request, unitSlug, seekerUniqueId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerUniqueId: string }> }
) {
  const { unitSlug, seekerUniqueId } = await params;
  return handleSeekerByIdDelete(request, unitSlug, seekerUniqueId);
}
