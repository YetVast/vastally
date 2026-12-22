import { NextRequest } from "next/server";
import {
  handleAdminSeekerRegistrationByIdGet,
  handleAdminSeekerRegistrationByIdPatch,
} from "@/lib/api/unit-seeker-admin-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ seekerId: string }> }
) {
  const { seekerId } = await params;
  return handleAdminSeekerRegistrationByIdGet(null, seekerId);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ seekerId: string }> }
) {
  const { seekerId } = await params;
  return handleAdminSeekerRegistrationByIdPatch(request, null, seekerId);
}
