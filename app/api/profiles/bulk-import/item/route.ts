import { NextRequest } from "next/server";
import { handleBulkImportItemPost } from "@/lib/api/profile-ingestion-handlers";

/** POST /api/profiles/bulk-import/item — Sequential single-file bulk import step */
export async function POST(request: NextRequest) {
  return handleBulkImportItemPost(request, null);
}
