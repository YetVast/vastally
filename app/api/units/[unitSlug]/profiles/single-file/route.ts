import { NextRequest } from "next/server";
import { handleProfileSingleFilePost } from "@/lib/api/profile-ingestion-handlers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleProfileSingleFilePost(request, unitSlug);
}
