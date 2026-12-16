import { NextRequest } from "next/server";
import { handleSeekerUploadPost } from "@/lib/api/unit-handlers";

export async function POST(request: NextRequest) {
  return handleSeekerUploadPost(request, null);
}
