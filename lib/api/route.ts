import type { NextRequest } from "next/server";
import {
  requireSignedIn,
  requireUnitAdmin,
  requireUnitMember,
  requireVmvAdmin,
  type SignedInAccess,
} from "@/lib/api/access";
import { errorResponse } from "@/lib/api/responses";
import { assertProtectedMutation } from "@/lib/auth/csrf";
import { HttpError } from "@/lib/errors";

type Params = Record<string, string>;
type Handler<P, Access> = (
  input: Access & { request: NextRequest; params: P }
) => Promise<Response> | Response;
type RouteHandler<P> = keyof P extends never
  ? (request: NextRequest) => Promise<Response>
  : (request: NextRequest, context: { params: Promise<P> }) => Promise<Response>;

const READ_METHODS = new Set(["GET", "HEAD"]);

/** Runs a handler and turns whatever it throws into a safe error response. */
export function publicRoute<P extends object = object>(
  handler: Handler<P, object>
): RouteHandler<P> {
  const route = async (request: NextRequest, context?: { params: Promise<P> }) => {
    try {
      return await handler({ request, params: ((await context?.params) ?? {}) as P });
    } catch (error) {
      return errorResponse(error);
    }
  };
  return route as RouteHandler<P>;
}

/**
 * Builds a route factory that checks access before the handler runs and, for every request that is
 * not a plain read, requires the signed-in user's CSRF token.
 */
function protectedRoute<Required extends object, Access extends SignedInAccess>(
  authorize: (params: Required) => Promise<Access>
) {
  return <P extends Required = Required>(handler: Handler<P, Access>): RouteHandler<P> =>
    publicRoute<P>(async ({ request, params }) => {
      const access = await authorize(params);
      if (!READ_METHODS.has(request.method)) {
        assertProtectedMutation(request, access.ctx.user);
      }
      return handler({ ...access, request, params });
    });
}

interface UnitParams {
  unitSlug: string;
}

/** Any signed-in user. */
export const signedInRoute = protectedRoute(requireSignedIn);
/** VMVAdmin only. */
export const vmvAdminRoute = protectedRoute(requireVmvAdmin);
/** The unit's UnitAdmins and VMVAdmin. */
export const unitAdminRoute = protectedRoute((params: UnitParams) =>
  requireUnitAdmin(params.unitSlug)
);
/** The unit's active members and admins. */
export const unitMemberRoute = protectedRoute((params: UnitParams) =>
  requireUnitMember(params.unitSlug)
);
/** Like {@link unitMemberRoute}, but VMVAdmin may also read an inactive unit's files. */
export const unitFileRoute = protectedRoute((params: UnitParams) =>
  requireUnitMember(params.unitSlug, { allowInactiveUnitForVmvAdmin: true })
);

export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Invalid JSON payload.");
  }
  return body as Record<string, unknown>;
}

const SERVER_OWNED_FIELDS = [
  "senderId",
  "receiverId",
  "authorId",
  "authorUserId",
  "ownerUserId",
  "unitId",
  "yvUserId",
  "isAnonymous",
  "contributorLabel",
  "source",
  "deviceMetadata",
  "status",
  "scope",
  "tokenHash",
];

/** Reads a JSON body, refusing fields that say who the caller is: only the session decides that. */
export async function readMemberJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await readJson(request);
  const spoofed = SERVER_OWNED_FIELDS.find((field) => body[field] !== undefined);
  if (spoofed) {
    throw new HttpError(
      400,
      `Client-supplied field "${spoofed}" is not permitted.`,
      "FORBIDDEN_IDENTITY_OVERRIDE"
    );
  }
  return body;
}

export async function readForm(request: NextRequest): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new HttpError(400, "Invalid multipart/form-data upload payload.");
  }
}

/** Text fields of a request body or form; anything that is not text counts as missing. */
export function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export async function toUpload(file: File) {
  return {
    name: file.name,
    mimeType: file.type,
    size: file.size,
    buffer: Buffer.from(await file.arrayBuffer()),
  };
}
