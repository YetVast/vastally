import { NextRequest } from "next/server";
import {
  handleBulkImportBatchPost,
  handleBulkImportDraftsGet,
} from "@/lib/api/profile-ingestion-handlers";

/** GET /api/profiles/bulk-import — List accessible persisted Draft profiles */
export async function GET() {
  return handleBulkImportDraftsGet(null);
}

/** POST /api/profiles/bulk-import — Sequential bulk import across multiple files */
export async function POST(request: NextRequest) {
  return handleBulkImportBatchPost(request, null);
}
