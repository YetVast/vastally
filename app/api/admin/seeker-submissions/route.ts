import { NextRequest } from "next/server";
import {
  handleAdminSeekerSubmissionsDelete,
  handleAdminSeekerSubmissionsGet,
  handleAdminSeekerSubmissionsPost,
} from "@/lib/api/unit-handlers";

export async function GET(request: NextRequest) {
  return handleAdminSeekerSubmissionsGet(request, null);
}

export async function POST(request: NextRequest) {
  return handleAdminSeekerSubmissionsPost(request, null);
}

export async function DELETE() {
  return handleAdminSeekerSubmissionsDelete(null);
}
