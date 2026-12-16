import { NextRequest } from "next/server";
import { handleConfigImageGet } from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleConfigImageGet(request, null);
}
