import { NextRequest } from "next/server";
import { handleProfilePastePost } from "@/lib/api/profile-ingestion-handlers";

/** POST /api/profiles/paste — Single-profile Paste Text extraction & Draft creation */
export async function POST(request: NextRequest) {
  return handleProfilePastePost(request, null);
}
