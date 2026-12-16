import { NextRequest } from "next/server";
import { handleConfigGet } from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleConfigGet(unitSlug);
}
