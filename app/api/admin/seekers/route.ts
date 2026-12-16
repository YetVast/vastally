import { handleAdminSeekersGet } from "@/lib/api/unit-handlers";

export async function GET() {
  return handleAdminSeekersGet(null);
}
