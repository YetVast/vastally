import { NextRequest } from "next/server";
import { handleAllianceActionPost } from "@/lib/api/seeker-experience-handlers";

export async function POST(request: NextRequest) {
  return handleAllianceActionPost(request, null);
}
