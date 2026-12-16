import { NextRequest } from "next/server";
import {
  handleAdminSubmissionsGet,
  handleAdminSubmissionsPost,
} from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSubmissionsGet(request, unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSubmissionsPost(request, unitSlug);
}
