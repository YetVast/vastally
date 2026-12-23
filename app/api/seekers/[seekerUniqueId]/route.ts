import { NextRequest } from "next/server";
import {
  handleSeekerByIdDelete,
  handleSeekerByIdGet,
  handleSeekerByIdPatch,
  handleSeekerByIdPut,
} from "@/lib/api/unit-handlers";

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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerByIdPatch(request, null, seekerUniqueId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string }> }
) {
  const { seekerUniqueId } = await params;
  return handleSeekerByIdDelete(request, null, seekerUniqueId);
}
