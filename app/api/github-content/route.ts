import { NextRequest } from "next/server";
import { handleGitHubContentGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleGitHubContentGet(request, null);
}
