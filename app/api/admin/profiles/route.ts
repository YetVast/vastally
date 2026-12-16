import { NextRequest } from "next/server";
import { handleAdminProfilesGet, handleAdminProfilesPost } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleAdminProfilesGet(request, null);
}

export async function POST(request: NextRequest) {
  return handleAdminProfilesPost(request, null);
}
