import { NextRequest } from "next/server";
import { handleAdminUnifiedProfilesGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleAdminUnifiedProfilesGet(request, null);
}
