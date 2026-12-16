import { NextRequest } from "next/server";
import {
  handleAdminNotificationsGet,
  handleAdminNotificationsPost,
} from "@/lib/api/unit-handlers";

export async function GET() {
  return handleAdminNotificationsGet(null);
}

export async function POST(request: NextRequest) {
  return handleAdminNotificationsPost(request, null);
}
