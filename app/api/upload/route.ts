import { NextRequest } from "next/server";
import { handleUploadPost } from "@/lib/api/unit-handlers";

export async function POST(request: NextRequest) {
  return handleUploadPost(request, null);
}
