import { NextRequest } from "next/server";
import { handleGitHubRepoCreatePost } from "@/lib/api/unit-handlers";

export async function POST(request: NextRequest) {
  return handleGitHubRepoCreatePost(null, request);
}
