import { NextRequest } from "next/server";
import {
  handleProfileByIdDelete,
  handleProfileByIdGet,
  handleProfileByIdPut,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleProfileByIdGet(unitSlug, profileId);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleProfileByIdPut(request, unitSlug, profileId);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleProfileByIdDelete(unitSlug, profileId);
}
