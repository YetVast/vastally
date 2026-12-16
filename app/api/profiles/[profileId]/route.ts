import { NextRequest } from "next/server";
import {
  handleProfileByIdDelete,
  handleProfileByIdGet,
  handleProfileByIdPut,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleProfileByIdGet(null, profileId);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleProfileByIdPut(request, null, profileId);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleProfileByIdDelete(null, profileId);
}
