import { NextRequest } from "next/server";
import { handleMatchesGet } from "@/lib/api/seeker-experience-handlers";

export async function GET(request: NextRequest) {
  return handleMatchesGet(request, null);
}
