import { NextRequest } from "next/server";
import { handleGitHubRepoCreatePost } from "@/lib/api/unit-handlers";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleGitHubRepoCreatePost(unitSlug);
}
