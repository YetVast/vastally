import { NextRequest } from "next/server";
import { handleAdminStatsGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleAdminStatsGet(request, null);
}
