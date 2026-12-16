import { NextRequest } from "next/server";
import { handleConfigImageGet } from "@/lib/api/unit-handlers";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleConfigImageGet(request, unitSlug);
}
