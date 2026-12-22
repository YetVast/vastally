import { NextRequest } from "next/server";
import {
  handleAdminSeekerRegistrationByIdGet,
  handleAdminSeekerRegistrationByIdPatch,
} from "@/lib/api/unit-seeker-admin-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerId: string }> }
) {
  const { unitSlug, seekerId } = await params;
  return handleAdminSeekerRegistrationByIdGet(unitSlug, seekerId);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitSlug: string; seekerId: string }> }
) {
  const { unitSlug, seekerId } = await params;
  return handleAdminSeekerRegistrationByIdPatch(request, unitSlug, seekerId);
}
