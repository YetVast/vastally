import { NextRequest } from "next/server";
import {
  handleShareLinksDeleteAll,
  handleShareLinksGet,
  handleShareLinksPost,
} from "@/lib/api/profile-share-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleShareLinksGet(null, profileId);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleShareLinksPost(request, null, profileId);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  return handleShareLinksDeleteAll(request, null, profileId);
}
