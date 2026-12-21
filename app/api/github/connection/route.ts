import { NextRequest } from "next/server";
import {
  handleGitHubConnectionDelete,
  handleGitHubConnectionGet,
} from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleGitHubConnectionGet(null, request);
}

export async function DELETE() {
  return handleGitHubConnectionDelete(null);
}
