import { NextRequest } from "next/server";
import {
  handleAdminSeekerRegistrationsGet,
  handleAdminSeekerRegistrationsPost,
} from "@/lib/api/unit-seeker-admin-handlers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleAdminSeekerRegistrationsGet(request, null);
}

export async function POST(request: NextRequest) {
  return handleAdminSeekerRegistrationsPost(request, null);
}
