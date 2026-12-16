import { handleConfigGet } from "@/lib/api/unit-handlers";

/** GET /api/config – public default unit configuration (no auth required) */
export async function GET() {
  return handleConfigGet(null);
}
