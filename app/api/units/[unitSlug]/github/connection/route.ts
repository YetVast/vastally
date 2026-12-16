import { NextRequest } from "next/server";
import {
  handleGitHubConnectionDelete,
  handleGitHubConnectionGet,
} from "@/lib/api/unit-handlers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleGitHubConnectionGet(unitSlug);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleGitHubConnectionDelete(unitSlug);
}
