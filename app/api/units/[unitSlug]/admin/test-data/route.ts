import { NextRequest } from "next/server";
import { handleAdminTestDataGet, handleAdminTestDataPost } from "@/lib/api/unit-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminTestDataGet(request, unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminTestDataPost(request, unitSlug);
}
