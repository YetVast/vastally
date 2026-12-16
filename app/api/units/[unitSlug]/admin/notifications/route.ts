import { NextRequest } from "next/server";
import {
  handleAdminNotificationsGet,
  handleAdminNotificationsPost,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminNotificationsGet(unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminNotificationsPost(request, unitSlug);
}
