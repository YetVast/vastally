import { NextRequest } from "next/server";
import {
  handleSeekerFileByIdDelete,
  handleSeekerFileByIdGet,
} from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  {
    params,
  }: { params: Promise<{ unitSlug: string; seekerUniqueId: string; fileId: string }> }
) {
  const { unitSlug, seekerUniqueId, fileId } = await params;
  return handleSeekerFileByIdGet(request, unitSlug, seekerUniqueId, fileId);
}

export async function DELETE(
  request: NextRequest,
  {
    params,
  }: { params: Promise<{ unitSlug: string; seekerUniqueId: string; fileId: string }> }
) {
  const { unitSlug, seekerUniqueId, fileId } = await params;
  return handleSeekerFileByIdDelete(request, unitSlug, seekerUniqueId, fileId);
}
