import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asApplicationId, asProviderSubjectId, asYvUserId } from "@yetvast/auth";
import { NonProductionInMemoryAuthStore } from "@yetvast/auth/persistence";
import {
  clearApplicationDiscoveryCache,
  generateAssertionSigningKeyPair,
  SessionAndApplicationService,
} from "@yetvast/auth/server";
import * as callbackRoute from "@/app/api/auth/callback/route";
import * as signInRoute from "@/app/api/auth/signin/route";
import * as signOutRoute from "@/app/api/auth/signout/route";
import * as switchRoute from "@/app/api/seeker/switch-unit/route";
import * as registrationsRoute from "@/app/api/units/[unitSlug]/admin/seeker-registrations/route";
import * as registrationRoute from "@/app/api/units/[unitSlug]/admin/seeker-registrations/[seekerId]/route";
import * as feedRoute from "@/app/api/units/[unitSlug]/feed/route";
import * as matchesRoute from "@/app/api/units/[unitSlug]/matches/route";
import * as enterRoute from "@/app/api/units/[unitSlug]/seeker/enter/route";
import * as meRoute from "@/app/api/units/[unitSlug]/seeker/me/route";
import * as seekersRoute from "@/app/api/units/[unitSlug]/seekers/route";
import UnitLayout from "@/app/[unitSlug]/layout";
import UnitAdminDashboardPage from "@/app/unitadmin/page";
import VmvAdminLayout from "@/app/vmv-admin/layout";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { MembersPanel } from "@/components/admin/MembersPanel";
import { SeekerSettingsClient } from "@/components/seeker/SeekerSettingsClient";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
  verifySeekerContextToken,
} from "@/lib/auth/seeker-context";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { getVmvControlPlaneStore, getVmvSeekerStore, resetAllStoresForTesting } from "@/lib/db";
import { FirestoreDocumentDatabase } from "@/lib/db/document-db";
import { VmvSeekerStore, VMV_SEEKERS_COLLECTION } from "@/lib/db/registration-store";
import { generateCanonicalSeekerId, generatePendingSeekerId } from "@/lib/vmv/seeker-id";
import { renderUnitHomePage, renderUnitSettingsPage } from "@/lib/vmv/unit-pages";
import { vmvSeekerService } from "@/services/vmv-seeker.service";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { callRoute, signIn, signOut } from "./helpers/app";
import { requestCookies } from "./helpers/cookies";
import { createFakeFirestore } from "./helpers/fake-firestore";
import { assignedAdmin, makeUnit, makeUser } from "./helpers/fixtures";

vi.stubGlobal("React", React);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  usePathname: () => "/hyderabad",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const APP_ORIGIN = "http://localhost:3000";
const AUTH_ORIGIN = "https://auth.example.test";
const CANONICAL_ID = /^(?!pending_).+_unit_[a-z]+_\d{4}[A-Z][a-z]{2}\d{8}$/;
const PENDING_ID = /^pending_[a-f0-9]{12}_unit_[a-z]+_\d{4}[A-Z][a-z]{2}\d{8}$/;

const readCookie = (response: Response, name: string) => {
  const value = new RegExp(`${name}=([^;]+)`).exec(response.headers.get("set-cookie") ?? "")?.[1];
  return value ? decodeURIComponent(value) : null;
};

describe("Joining a bureau, and staying inside it", () => {
  const vmvAdmin = makeUser("vmv_admin_root");
  const hydAdmin = makeUser("admin_hyd_01");
  const blrAdmin = makeUser("admin_blr_01");
  const stranger = makeUser("yvuser123", { displayName: "Ananya Rao" });
  const invited = makeUser("yvinvited456", {
    displayName: "Karthik Nair",
    email: "Karthik.Nair@Example.Test",
  });
  const hyd = makeUnit("hyderabad", { displayName: "Hyderabad", ...assignedAdmin(hydAdmin) });
  const blr = makeUnit("bengaluru", { displayName: "Bengaluru", ...assignedAdmin(blrAdmin) });
  const closed = makeUnit("chennai", { status: "SUSPENDED", ...assignedAdmin(hydAdmin) });
  const api = (slug: string) => `/api/units/${slug}`;

  /** What happens when the browser arrives after signing in. Keeps the cookie it is given. */
  async function enter(slug: string) {
    const { response } = await callRoute(enterRoute.GET, `${api(slug)}/seeker/enter`, {
      unitSlug: slug,
    });
    const cookie = readCookie(response, SEEKER_CONTEXT_COOKIE_NAME);
    if (cookie) requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, cookie);
    const location = new URL(response.headers.get("location")!);
    return { cookie, path: location.pathname, refused: location.searchParams.get("seeker_error"), response };
  }
  const listRegistrations = (slug: string, query = "") =>
    callRoute(registrationsRoute.GET, `${api(slug)}/admin/seeker-registrations${query}`, {
      unitSlug: slug,
    });
  const invite = (slug: string, body: object) =>
    callRoute(
      registrationsRoute.POST,
      `${api(slug)}/admin/seeker-registrations`,
      { unitSlug: slug },
      { body }
    );
  const decide = (slug: string, seekerId: string, action: string, reason?: string) =>
    callRoute(
      registrationRoute.PATCH,
      `${api(slug)}/admin/seeker-registrations/${seekerId}`,
      { unitSlug: slug, seekerId },
      { method: "PATCH", body: { action, reason } }
    );
  const readMe = (slug: string) =>
    callRoute(meRoute.GET, `${api(slug)}/seeker/me`, { unitSlug: slug });
  const registrationOf = async (user: VastSessionUser, unit: UnitRecord) =>
    (await getVmvSeekerStore().getSeekerByUserAndUnit(user.yvUserId, unit.unitId))!;

  beforeEach(async () => {
    resetAllStoresForTesting();
    clearApplicationDiscoveryCache();
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", vmvAdmin.yvUserId);
    vi.stubEnv("YETVAST_AUTH_ORIGIN", AUTH_ORIGIN);
    vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", APP_ORIGIN);
    for (const unit of [hyd, blr, closed]) await getVmvControlPlaneStore().createUnitAtomic(unit);
  });

  afterEach(() => {
    signOut();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubGlobal("React", React);
  });

  it("gives registrations readable IDs that hide the email address", () => {
    const moment = new Date("2026-12-22T15:30:45.000Z");
    expect(generateCanonicalSeekerId("yvuser123", "unit_hyderabad", moment)).toBe(
      "yvuser123_unit_hyderabad_2026Dec22153045"
    );
    const pending = generatePendingSeekerId("User@Example.Test", "unit_hyderabad", moment);
    expect(pending).toMatch(PENDING_ID);
    expect(pending).not.toMatch(CANONICAL_ID);
    expect(pending).not.toContain("example");
  });

  it("remembers whether the sign-in service verified the email address", async () => {
    const authStore = new NonProductionInMemoryAuthStore();
    const auth = new SessionAndApplicationService(authStore, {
      issuer: AUTH_ORIGIN,
      assertionSigningSecret: "0123456789abcdef0123456789abcdef",
      assertionSigningKey: generateAssertionSigningKeyPair({ kid: "test-key", alg: "EdDSA" }),
      dnsResolver: async () => [["yetvast-verified"]],
    });
    const owner = asYvUserId(vmvAdmin.yvUserId);
    const now = new Date().toISOString();
    await authStore.runInTransaction((tx) =>
      tx.saveUser({
        yvUserId: owner,
        status: "active",
        displayName: "Root",
        primaryEmail: "root@example.test",
        primaryEmailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
    );
    const { applicationId } = await auth.requestApplicationRegistration(
      { applicationName: "VMV Local", primaryUrl: APP_ORIGIN },
      owner
    );
    await auth.verifyDomainOwnership(applicationId);
    await auth.approveApplication(applicationId, owner, "Approved");

    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/applications/discover") {
        const { application, primaryOrigin, callbackUrl } =
          await auth.resolveApplicationConfigurationWithDiagnostics({
            expectedOrigin: url.searchParams.get("origin") ?? "",
          });
        return Response.json({ ...application, primaryOrigin, callbackUrl });
      }
      if (url.pathname === "/api/token") {
        const body = JSON.parse(String(init?.body));
        const { assertionToken } = await auth.exchangeAuthorizationCode({
          applicationId: asApplicationId(body.app_id),
          code: body.code,
          redirectUri: body.redirect_uri,
          codeVerifier: body.code_verifier,
        });
        return Response.json({ assertion_token: assertionToken });
      }
      if (url.pathname === "/.well-known/jwks.json") return Response.json(auth.getJwks());
      return new Response("Not Found", { status: 404 });
    });

    for (const emailVerified of [true, false]) {
      const started = await callRoute(
        signInRoute.GET,
        "/api/auth/signin?returnTo=/api/units/hyderabad/seeker/enter",
        {}
      );
      const asked = new URL(started.response.headers.get("location")!).searchParams;
      const { rawCode } = await auth.issueAuthorizationCode({
        applicationId,
        redirectUri: `${APP_ORIGIN}/api/auth/callback`,
        appState: asked.get("state")!,
        appCodeChallenge: asked.get("code_challenge")!,
        authKind: "persistent",
        yvUserId: asYvUserId(`person_${emailVerified}`),
        provider: "google",
        providerSubjectId: asProviderSubjectId(`subject_${emailVerified}`),
        displayName: "Claim Test",
        email: "claim@example.test",
        emailVerified,
        authenticatedAt: now,
      });
      const query = new URLSearchParams({ code: rawCode, state: asked.get("state")! });
      const flow = readCookie(started.response, OAUTH_COOKIE_NAME)!;
      const finished = await callRoute(callbackRoute.GET, `/api/auth/callback?${query}`, {}, {
        headers: { cookie: `${OAUTH_COOKIE_NAME}=${encodeURIComponent(flow)}` },
      });
      expect(finished.status).toBe(307);
      const session = verifySessionToken(readCookie(finished.response, SESSION_COOKIE_NAME)!);
      expect(session?.emailVerified).toBe(emailVerified);
    }

    const { response } = await callRoute(signOutRoute.POST, "/api/auth/signout", {}, { method: "POST" });
    expect(response.headers.get("set-cookie")).toContain(SEEKER_CONTEXT_COOKIE_NAME);
  });

  it("lets a stranger see nothing until the bureau has approved them", async () => {
    await signIn(stranger);
    const first = await enter("hyderabad");
    expect(first).toMatchObject({ refused: "SEEKER_PENDING_APPROVAL", cookie: null });
    const { seekerId } = await registrationOf(stranger, hyd);
    expect(seekerId).toMatch(CANONICAL_ID);

    const params = { unitSlug: "hyderabad" };
    expect((await readMe("hyderabad")).status).toBe(403);
    expect((await callRoute(matchesRoute.GET, `${api("hyderabad")}/matches`, params)).status).toBe(403);
    const home = renderToStaticMarkup(
      await renderUnitHomePage({ ...params, seekerError: "SEEKER_PENDING_APPROVAL" })
    );
    expect(home).toMatch(/waiting for .*approval/i);
    expect(home).not.toContain("Add Profile");

    // Asking again changes nothing, and a member can not approve themselves.
    expect((await enter("hyderabad")).refused).toBe("SEEKER_PENDING_APPROVAL");
    expect((await decide("hyderabad", seekerId, "APPROVE")).status).toBe(403);

    await signIn(hydAdmin);
    const waiting = await listRegistrations("hyderabad", "?status=PENDING_APPROVAL");
    expect(waiting.body.seekers).toMatchObject([{ seekerId, displayName: "Ananya Rao" }]);
    const approved = await decide("hyderabad", seekerId, "APPROVE");
    expect(approved.body.seeker).toMatchObject({
      status: "ACTIVE",
      approvedByYvUserId: hydAdmin.yvUserId,
    });
    expect((await decide("hyderabad", seekerId, "APPROVE")).status).toBe(409);

    await signIn(stranger);
    const welcomed = await enter("hyderabad");
    expect(welcomed).toMatchObject({ path: "/hyderabad", refused: null });
    const setCookie = welcomed.response.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect((await readMe("hyderabad")).body.seeker).toMatchObject({ seekerId, status: "ACTIVE" });
  });

  it("makes one request per person and bureau, even when five arrive at once", async () => {
    const store = getVmvSeekerStore();
    const arrive = (unit: UnitRecord) =>
      store.enterUnit({
        yvUserId: stranger.yvUserId,
        unitId: unit.unitId,
        unitSlug: unit.slug,
        email: stranger.email,
        emailVerified: true,
        displayName: stranger.displayName,
        now: new Date("2026-12-22T15:20:00.000Z"),
      });
    const results = await Promise.all(Array.from({ length: 5 }, () => arrive(hyd)));
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await store.listSeekersByUnit(hyd.unitId)).toHaveLength(1);

    const elsewhere = await arrive(blr);
    expect(elsewhere.created).toBe(true);
    expect(elsewhere.seeker.seekerId).not.toBe(results[0].seeker.seekerId);

    await signIn(stranger);
    expect((await enter("chennai")).refused).toBe("UNIT_INACTIVE");
  });

  it("lets a bureau invite somebody by email, and only that bureau", async () => {
    const email = "karthik.nair@example.test";
    await signIn(blrAdmin);
    expect((await invite("hyderabad", { email })).status).toBe(403);
    expect((await listRegistrations("hyderabad")).status).toBe(403);
    await signIn(stranger);
    expect((await listRegistrations("hyderabad")).status).toBe(403);

    await signIn(hydAdmin);
    const created = await invite("hyderabad", {
      email: "  Karthik.Nair@Example.Test  ",
      displayName: "Karthik",
      yvUserId: "fake_id",
      status: "ACTIVE",
      role: "UNIT_ADMIN",
    });
    expect(created.status).toBe(201);
    const invitation = created.body.seeker;
    expect(invitation).toMatchObject({
      status: "PENDING_IDENTITY",
      yvUserId: null,
      identityLinked: false,
      registrationSource: "UNIT_ADMIN_CREATED",
      createdByYvUserId: hydAdmin.yvUserId,
      emailNormalized: email,
      linkedAt: null,
    });
    expect(invitation.seekerId).toMatch(PENDING_ID);
    const stored = (await getVmvSeekerStore().getSeekerById(invitation.seekerId))!;
    expect(() => signSeekerContextToken({ seeker: stored, sessionUser: invited })).toThrow(
      /pending or inactive/i
    );
    const again = await invite("hyderabad", { email });
    expect(again).toMatchObject({ status: 409, body: { code: "EMAIL_ALREADY_PENDING" } });

    // The other bureau knows the same person independently, and neither sees the other's record.
    await signIn(blrAdmin);
    const elsewhere = await invite("bengaluru", { email });
    expect(elsewhere.status).toBe(201);
    const { seekerId: otherId } = elsewhere.body.seeker;
    await signIn(hydAdmin);
    expect((await decide("hyderabad", otherId, "SUSPEND")).status).toBe(404);
    expect((await listRegistrations("hyderabad")).body.seekers).toHaveLength(1);

    // Only a verified address can take up the invitation, and not while it is on hold.
    for (const emailVerified of [false, undefined]) {
      await signIn({ ...invited, emailVerified });
      expect((await enter("hyderabad")).refused).toBe("EMAIL_VERIFICATION_REQUIRED");
    }
    await signIn(hydAdmin);
    const held = await decide("hyderabad", invitation.seekerId, "SUSPEND", "Hold invite");
    expect(held.body.seeker.status).toBe("SUSPENDED");
    await signIn(invited);
    expect((await enter("hyderabad")).refused).toBe("SEEKER_SUSPENDED");
    await signIn(hydAdmin);
    const released = await decide("hyderabad", invitation.seekerId, "REACTIVATE");
    expect(released.body.seeker).toMatchObject({ status: "PENDING_IDENTITY", yvUserId: null });

    await signIn(invited);
    expect(await enter("hyderabad")).toMatchObject({ path: "/hyderabad", refused: null });
    const linked = await registrationOf(invited, hyd);
    expect(linked).toMatchObject({
      status: "ACTIVE",
      registrationSource: "UNIT_ADMIN_CREATED",
      createdByYvUserId: hydAdmin.yvUserId,
      createdAt: invitation.createdAt,
      previousPendingSeekerId: invitation.seekerId,
    });
    expect(linked.seekerId).toMatch(CANONICAL_ID);
    expect(await getVmvSeekerStore().getSeekerById(invitation.seekerId)).toBeNull();
    expect((await getVmvSeekerStore().getSeekerById(otherId))?.status).toBe("PENDING_IDENTITY");
  });

  it("gives an invitation to one person only, also in Firestore", async () => {
    const fake = createFakeFirestore();
    const store = new VmvSeekerStore(new FirestoreDocumentDatabase(() => fake.db));
    const unit = { unitId: hyd.unitId, unitSlug: hyd.slug };
    await store.inviteSeeker({
      ...unit,
      email: "Maya@Example.Test",
      displayName: "Maya",
      createdByYvUserId: hydAdmin.yvUserId,
      now: new Date("2026-12-22T14:00:00.000Z"),
    });
    const claims = await Promise.allSettled(
      ["yv_maya", "yv_hijacker"].map((yvUserId) =>
        store.enterUnit({
          ...unit,
          yvUserId,
          email: "maya@example.test",
          emailVerified: true,
          displayName: yvUserId,
          now: new Date("2026-12-22T15:00:00.000Z"),
        })
      )
    );
    expect(claims.map((claim) => claim.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(claims.find((claim) => claim.status === "rejected")).toMatchObject({
      reason: { code: "EMAIL_ALREADY_REGISTERED" },
    });
    const ids = [...fake.collections.get(VMV_SEEKERS_COLLECTION)!.keys()];
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatch(CANONICAL_ID);
    expect([...fake.accessed]).toEqual([VMV_SEEKERS_COLLECTION]);
  });

  it("treats invited and approved members alike, and keeps both inside their bureau", async () => {
    await getVmvSeekerStore().inviteSeeker({
      unitId: hyd.unitId,
      unitSlug: hyd.slug,
      email: invited.email!,
      displayName: null,
      createdByYvUserId: hydAdmin.yvUserId,
      now: new Date(),
    });
    const visibleFields: string[][] = [];
    for (const [user, firstName] of [
      [stranger, "Meera"],
      [invited, "Leela"],
    ] as const) {
      await signIn(user, hyd);
      const me = await readMe("hyderabad");
      expect(me.status).toBe(200);
      expect(me.body.unitContext).toMatchObject({ role: "SEEKER", unitId: hyd.unitId });
      expect(me.body.seeker.registrationSource).toBeUndefined();
      visibleFields.push(Object.keys(me.body.seeker).sort());

      const updated = await callRoute(
        meRoute.PATCH,
        `${api("hyderabad")}/seeker/me`,
        { unitSlug: "hyderabad" },
        {
          method: "PATCH",
          body: { displayName: "New name", role: "VMV_ADMIN", unitId: blr.unitId },
        }
      );
      expect(updated.body.seeker).toMatchObject({
        displayName: "New name",
        role: "SEEKER",
        unitId: hyd.unitId,
      });
      const candidate = await callRoute(
        seekersRoute.POST,
        `${api("hyderabad")}/seekers`,
        { unitSlug: "hyderabad" },
        { body: { profileType: "BRIDE", firstName, surname: "Rao", dateOfBirth: "1996-02-01" } }
      );
      expect(candidate.status).toBe(201);

      const other = { unitSlug: "bengaluru" };
      expect((await readMe("bengaluru")).status).toBe(403);
      expect((await callRoute(feedRoute.GET, `${api("bengaluru")}/feed`, other)).status).toBe(403);
      const secret = React.createElement("div", null, "SECRET");
      const otherBureau = renderToStaticMarkup(
        await UnitLayout({ params: Promise.resolve(other), children: secret })
      );
      expect(otherBureau).toContain("Active Unit Context Bound");
      const console = renderToStaticMarkup(await VmvAdminLayout({ children: secret }));
      const dashboard = renderToStaticMarkup(
        await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
      );
      for (const html of [console, dashboard]) expect(html).toContain("403");
      expect(otherBureau + console).not.toContain("SECRET");
    }
    expect(visibleFields[0]).toEqual(visibleFields[1]);
  });

  it("refuses changed cookies, and suspended members at once", async () => {
    await signIn(stranger, hyd);
    const cookie = requestCookies.get(SEEKER_CONTEXT_COOKIE_NAME)!;
    expect(verifySeekerContextToken(`${cookie}x`, stranger)).toBeNull();
    requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, `${cookie}x`);
    expect((await readMe("hyderabad")).status).toBe(403);
    requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, cookie);
    expect((await readMe("hyderabad")).status).toBe(200);

    const { seekerId } = await registrationOf(stranger, hyd);
    await getVmvSeekerStore().changeStatus({
      seekerId,
      unitId: hyd.unitId,
      action: "SUSPEND",
      actorYvUserId: hydAdmin.yvUserId,
      reason: "Policy violation",
      now: new Date(),
    });
    expect(await readMe("hyderabad")).toMatchObject({
      status: 403,
      body: { code: "SEEKER_SUSPENDED" },
    });
  });

  it("switches bureaus only on purpose, and only to one that accepts the member", async () => {
    await signIn(stranger, blr);
    await signIn(stranger, hyd);
    const switchTo = (targetUnitSlug: string, headers?: Record<string, string>) =>
      callRoute(switchRoute.POST, "/api/seeker/switch-unit", {}, { body: { targetUnitSlug }, headers });

    expect((await switchTo("bengaluru", { "x-csrf-token": "forged" })).status).toBe(403);
    expect((await enter("bengaluru")).cookie).toBeNull();
    const switched = await switchTo("bengaluru");
    expect(switched.status).toBe(200);
    const cookie = readCookie(switched.response, SEEKER_CONTEXT_COOKIE_NAME)!;
    expect(verifySeekerContextToken(cookie, { ...stranger, sessionId: `session-${stranger.yvUserId}` }))
      .toMatchObject({ unitId: blr.unitId });

    await signIn(invited, hyd);
    const refused = await switchTo("bengaluru");
    expect(refused).toMatchObject({ status: 403, body: { code: "SEEKER_PENDING_APPROVAL" } });
    expect(readCookie(refused.response, SEEKER_CONTEXT_COOKIE_NAME)).toBeNull();
  });

  it("never registers administrators as members of their own bureau", async () => {
    for (const admin of [vmvAdmin, hydAdmin]) {
      await signIn(admin);
      expect(await enter("hyderabad")).toMatchObject({ path: "/hyderabad", cookie: null });
      expect(await registrationOf(admin, hyd)).toBeNull();
    }
  });

  it("shows the registration screens", async () => {
    const panel = renderToStaticMarkup(
      React.createElement(MembersPanel, {
        unitSlug: "hyderabad",
        unitDisplayName: "Hyderabad",
        onWaitingCountChange: () => {},
      })
    );
    for (const text of ["Invite Member", "Waiting for Approval", "Search by name or email..."]) {
      expect(panel).toContain(text);
    }
    const dashboard = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        unitId: hyd.unitId,
        unitSlug: "hyderabad",
        unitDisplayName: "Hyderabad",
        initialWaiting: { members: 3, contacts: 0 },
      })
    );
    expect(dashboard).toContain('data-testid="admin-section-members"');
    expect(dashboard).toContain('aria-label="3 waiting"');
    expect(dashboard).toContain('data-testid="admin-section-contacts"');

    const notice = renderToStaticMarkup(
      React.createElement(UnitSwitchNoticeCard, {
        activeUnitSlug: "hyderabad",
        requestedUnitSlug: "bengaluru",
        requestedUnitName: "Bengaluru",
      })
    );
    for (const text of ["Active Unit Context Bound", "/hyderabad", "Switch to Bengaluru"]) {
      expect(notice).toContain(text);
    }

    await signIn(stranger, hyd);
    const registration = await registrationOf(stranger, hyd);
    const settings = renderToStaticMarkup(await renderUnitSettingsPage({ unitSlug: "hyderabad" }));
    for (const text of ["Hyderabad — Seeker Settings", registration.seekerId, "Switch Active Unit"]) {
      expect(settings).toContain(text);
    }
    const client = renderToStaticMarkup(
      React.createElement(SeekerSettingsClient, {
        unitDisplayName: "Hyderabad",
        unitSlug: "hyderabad",
        seeker: vmvSeekerService.toSelfDto(registration),
        otherActiveUnits: [blr],
      })
    );
    expect(client).toContain("Profile Preferences");
  });
});
