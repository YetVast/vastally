import { NextRequest } from "next/server";
import {
  handleAdminSeekerRegistrationsGet,
  handleAdminSeekerRegistrationsPost,
} from "@/lib/api/unit-seeker-admin-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSeekerRegistrationsGet(request, unitSlug);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string }> }
) {
  const { unitSlug } = await params;
  return handleAdminSeekerRegistrationsPost(request, unitSlug);
}
