import { NextRequest } from "next/server";
import { handleGitHubConnectGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleGitHubConnectGet(request, null);
}
