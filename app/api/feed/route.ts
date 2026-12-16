import { NextRequest } from "next/server";
import { handleFeedGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleFeedGet(request, null);
}
