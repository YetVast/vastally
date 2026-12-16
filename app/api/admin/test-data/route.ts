import { NextRequest } from "next/server";
import { handleAdminTestDataGet, handleAdminTestDataPost } from "@/lib/api/unit-handlers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleAdminTestDataGet(request, null);
}

export async function POST(request: NextRequest) {
  return handleAdminTestDataPost(request, null);
}
