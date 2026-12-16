import { NextRequest } from "next/server";
import { handleProfilesGet, handleProfilesPost } from "@/lib/api/unit-handlers";

export async function GET() {
  return handleProfilesGet(null);
}

export async function POST(request: NextRequest) {
  return handleProfilesPost(request, null);
}
