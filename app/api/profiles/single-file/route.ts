import { NextRequest } from "next/server";
import { handleProfileSingleFilePost } from "@/lib/api/profile-ingestion-handlers";

/** POST /api/profiles/single-file — Single-profile Image/PDF/DOCX upload & Draft creation */
export async function POST(request: NextRequest) {
  return handleProfileSingleFilePost(request, null);
}
