import { NextRequest } from "next/server";
import { handleSeekersGet, handleSeekersPost } from "@/lib/api/unit-handlers";

/** GET /api/seekers – list seeker records owned by current user (or all if UnitAdmin) */
export async function GET() {
  return handleSeekersGet(null);
}

/** POST /api/seekers – shared add-profile creation endpoint for UnitAdmin and Seeker */
export async function POST(request: NextRequest) {
  return handleSeekersPost(request, null);
}
