import { NextRequest } from "next/server";
import { handleAdminSubmissionsGet, handleAdminSubmissionsPost } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleAdminSubmissionsGet(request, null);
}

export async function POST(request: NextRequest) {
  return handleAdminSubmissionsPost(request, null);
}
