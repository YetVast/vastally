import { NextRequest } from "next/server";
import { handleAdminSettingsGet, handleAdminSettingsPost } from "@/lib/api/unit-handlers";

export async function GET() {
  return handleAdminSettingsGet(null);
}

export async function POST(request: NextRequest) {
  return handleAdminSettingsPost(request, null);
}
