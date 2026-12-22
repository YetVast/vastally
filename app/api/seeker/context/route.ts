import { NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { resolveUnitById } from "@/lib/vmv/unit-resolver";
import { vmvSeekerService } from "@/services/vmv-seeker.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET() {
  const resolved = await resolveServerAuthContext({ resolveUnitRoles: false });
  if (!resolved.context) {
    return NextResponse.json(
      { authenticated: false, bound: false, unitContext: null },
      { status: 200, headers: NO_STORE }
    );
  }

  const csrfToken = issueCsrfToken(resolved.context.user, "seeker-switch-unit");
  const cookieState = await readSeekerContextCookie(resolved.context.user);
  if (!cookieState.present || !cookieState.payload) {
    return NextResponse.json(
      {
        authenticated: true,
        bound: false,
        unitContext: null,
        invalidCookie: cookieState.present && !cookieState.payload,
        csrfToken,
      },
      { status: 200, headers: NO_STORE }
    );
  }

  try {
    const unit = await resolveUnitById(cookieState.payload.unitId);
    if (!unit) {
      return NextResponse.json(
        { authenticated: true, bound: false, unitContext: null, csrfToken },
        { status: 200, headers: NO_STORE }
      );
    }
    const validated = await vmvSeekerService.validateActiveSeekerContext(
      resolved.context,
      unit,
      cookieState.payload
    );
    return NextResponse.json(
      {
        authenticated: true,
        bound: true,
        unitContext: validated.unitContext,
        unit: {
          unitId: unit.unitId,
          slug: unit.slug,
          displayName: unit.displayName,
        },
        csrfToken,
      },
      { status: 200, headers: NO_STORE }
    );
  } catch (error) {
    const err = error as Error & { code?: string };
    return NextResponse.json(
      {
        authenticated: true,
        bound: false,
        unitContext: null,
        errorCode: err.code || "INVALID_SEEKER_CONTEXT",
        error: err.message,
        csrfToken,
      },
      { status: 200, headers: NO_STORE }
    );
  }
}
