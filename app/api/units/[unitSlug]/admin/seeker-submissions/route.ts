import { NextRequest } from "next/server";
import {
  handleAdminSeekerSubmissionsDelete,
  handleAdminSeekerSubmissionsGet,
  handleAdminSeekerSubmissionsPost,
} from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSeekerSubmissionsGet(request, unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSeekerSubmissionsPost(request, unitSlug);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSeekerSubmissionsDelete(unitSlug);
}
