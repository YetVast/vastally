import { NextRequest } from "next/server";
import {
  handleSeekerFileByIdDelete,
  handleSeekerFileByIdGet,
} from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string; fileId: string }> }
) {
  const { seekerUniqueId, fileId } = await params;
  return handleSeekerFileByIdGet(request, null, seekerUniqueId, fileId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ seekerUniqueId: string; fileId: string }> }
) {
  const { seekerUniqueId, fileId } = await params;
  return handleSeekerFileByIdDelete(request, null, seekerUniqueId, fileId);
}
