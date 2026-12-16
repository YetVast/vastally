import { NextRequest } from "next/server";
import { handleAdminModerationPost } from "@/lib/api/unit-handlers";

export async function POST(request: NextRequest) {
  return handleAdminModerationPost(request, null);
}
