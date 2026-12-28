import { NextRequest as BaseRequest } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { CSRF_HEADER, issueCsrfToken } from "@/lib/auth/csrf";
import { SEEKER_CONTEXT_COOKIE_NAME, signSeekerContextToken } from "@/lib/auth/seeker-context";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { getVmvSeekerStore } from "@/lib/db";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";
import { requestCookies } from "./cookies";

const READ_METHODS = ["GET", "HEAD"];
let session: { user: VastSessionUser | null } = { user: null };

/** Whoever `holder` says is signed in is also the one sending the requests. */
export function signRequestsAs(holder: { user: VastSessionUser | null }): void {
  session = holder;
}

/** A request the way the app's own pages send it: with the signed-in person's CSRF token. */
export class NextRequest extends BaseRequest {
  constructor(...args: ConstructorParameters<typeof BaseRequest>) {
    super(...args);
    if (session.user && !READ_METHODS.includes(this.method) && !this.headers.has(CSRF_HEADER)) {
      this.headers.set(CSRF_HEADER, issueCsrfToken(session.user));
    }
  }
}

/** Registers somebody with a bureau, including the bureau's approval. */
export async function registerMember(
  user: VastSessionUser,
  unit: { unitId: string; slug: string },
  now = new Date()
): Promise<VmvSeekerRecord> {
  const store = getVmvSeekerStore();
  const { seeker } = await store.enterUnit({
    yvUserId: user.yvUserId,
    unitId: unit.unitId,
    unitSlug: unit.slug,
    email: user.email,
    emailVerified: true,
    displayName: user.displayName,
    now,
  });
  if (seeker.status !== "PENDING_APPROVAL") return seeker;
  return store.changeStatus({
    seekerId: seeker.seekerId,
    unitId: unit.unitId,
    action: "APPROVE",
    actorYvUserId: "test-unit-admin",
    now,
  });
}

/**
 * Signs somebody in with a real session cookie. With `unit` they are also an approved member who
 * has entered that bureau.
 */
export async function signIn(
  user: VastSessionUser,
  unit?: { unitId: string; slug: string }
): Promise<void> {
  const sessionUser = { ...user, sessionId: user.sessionId ?? `session-${user.yvUserId}` };
  session = { user: sessionUser };
  requestCookies.clear();
  requestCookies.set(SESSION_COOKIE_NAME, signSessionToken(sessionUser));
  if (unit) {
    const member = await registerMember(user, unit);
    requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, memberCookie(member, sessionUser));
  }
}

/** Signs a member in and returns what the services get to know about them. */
export async function signInAs(
  user: VastSessionUser,
  unit: { unitId: string; slug: string },
  { asMember = true } = {}
): Promise<ServerAuthorizationContext> {
  await signIn(user, asMember ? unit : undefined);
  return (await resolveServerAuthContext({ unitSlug: unit.slug })).context!;
}

export function signOut(): void {
  session = { user: null };
  requestCookies.clear();
}

/** Calls a route handler the way Next.js does, and reads its JSON answer. */
export async function callRoute<P>(
  handler: (request: BaseRequest, context: { params: Promise<P> }) => Promise<Response>,
  path: string,
  params: P,
  init: { method?: string; body?: object | FormData; headers?: Record<string, string> } = {}
) {
  const isForm = init.body instanceof FormData;
  const response = await handler(
    new NextRequest(`http://localhost:3000${path}`, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: init.headers,
      body: isForm ? (init.body as FormData) : init.body && JSON.stringify(init.body),
    }),
    { params: Promise.resolve(params) }
  );
  const isJson = response.headers.get("content-type")?.includes("application/json");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, response, body: (isJson ? await response.json() : null) as any };
}

/** The value of the cookie that keeps a member signed in to one bureau. */
export function memberCookie(seeker: VmvSeekerRecord, sessionUser: VastSessionUser): string {
  return signSeekerContextToken({ seeker, sessionUser }).token;
}
