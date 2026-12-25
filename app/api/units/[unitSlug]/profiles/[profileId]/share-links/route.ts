import { NextRequest } from "next/server";
import {
  handleShareLinksDeleteAll,
  handleShareLinksGet,
  handleShareLinksPost,
} from "@/lib/api/profile-share-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleShareLinksGet(unitSlug, profileId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleShareLinksPost(request, unitSlug, profileId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; profileId: string }> }
) {
  const { unitSlug, profileId } = await params;
  return handleShareLinksDeleteAll(request, unitSlug, profileId);
}
