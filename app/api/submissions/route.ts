import { NextRequest } from "next/server";
import { handleSubmissionsGet, handleSubmissionsPost } from "@/lib/api/unit-handlers";

export async function GET() {
  return handleSubmissionsGet(null);
}

export async function POST(request: NextRequest) {
  return handleSubmissionsPost(request, null);
}
