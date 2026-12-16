import { NextRequest } from "next/server";
import { handleNotificationsGet, handleNotificationsPost } from "@/lib/api/unit-handlers";

export async function GET() {
  return handleNotificationsGet(null);
}

export async function POST(request: NextRequest) {
  return handleNotificationsPost(request, null);
}
