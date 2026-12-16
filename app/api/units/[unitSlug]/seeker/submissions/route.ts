import { NextRequest } from "next/server";
import {
  handleSeekerSubmissionsGet,
  handleSeekerSubmissionsPost,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleSeekerSubmissionsGet(unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleSeekerSubmissionsPost(request, unitSlug);
}
