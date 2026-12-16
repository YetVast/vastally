import { NextRequest } from "next/server";
import {
  handleSeekerSubmissionsGet,
  handleSeekerSubmissionsPost,
} from "@/lib/api/unit-handlers";

export async function GET() {
  return handleSeekerSubmissionsGet(null);
}

export async function POST(request: NextRequest) {
  return handleSeekerSubmissionsPost(request, null);
}
