import { HttpError } from "@/lib/errors";
import { parseEmail, parseYvUserId } from "@/lib/vmv/unit-input";
import type {
  AddUnitAdminInput,
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentStatus,
  UpdateUnitAdminInput,
} from "@/types/vmv";

/** Who makes a change, and when. */
export interface UnitChangeStamp {
  userId: string;
  userName: string;
  now: string;
}

const STATUSES: ReadonlySet<UnitAdminAssignmentStatus> = new Set([
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
]);

const parseDisplayName = (raw: unknown) =>
  typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 120) : undefined;

export function newUnitAdmin(
  admin: { email: string; yvUserId?: string | null; displayName?: string },
  { userId, userName, now }: UnitChangeStamp
): EmbeddedUnitAdminRecord {
  return {
    yvUserId: admin.yvUserId ?? null,
    email: admin.email,
    displayName: admin.displayName ?? admin.email,
    status: "ACTIVE",
    assignedAt: now,
    assignedByYvUserId: userId,
    assignedByName: userName,
    updatedAt: now,
  };
}

function reactivated(
  admin: EmbeddedUnitAdminRecord,
  changes: Partial<EmbeddedUnitAdminRecord>,
  now: string
): EmbeddedUnitAdminRecord {
  const { revokedAt: _at, revocationReason: _reason, ...rest } = admin;
  return { ...rest, ...changes, status: "ACTIVE", updatedAt: now };
}

const replaceAt = <T>(list: T[], index: number, value: T) =>
  list.map((item, i) => (i === index ? value : item));

function findByUserId(admins: EmbeddedUnitAdminRecord[], userId: string | null): number {
  return userId
    ? admins.findIndex((admin) => admin.yvUserId?.toLowerCase() === userId.toLowerCase())
    : -1;
}

/**
 * Makes the active UnitAdmins match a list of emails. Accounts that already accepted an
 * invitation keep their assignment; whoever is not on the list any more loses access.
 */
export function setUnitAdminEmails(
  admins: EmbeddedUnitAdminRecord[],
  emails: string[],
  stamp: UnitChangeStamp
): EmbeddedUnitAdminRecord[] {
  const listed = emails.map((email) => {
    const known = admins.find((admin) => admin.email === email);
    return known
      ? reactivated(known, { displayName: known.displayName || email }, stamp.now)
      : newUnitAdmin({ email }, stamp);
  });
  const others = admins
    .filter((admin) => !emails.includes(admin.email))
    .map((admin) =>
      admin.status === "ACTIVE"
        ? {
            ...admin,
            status: "REVOKED" as const,
            revokedAt: stamp.now,
            revocationReason: "Removed from unit UnitAdmin emails",
            updatedAt: stamp.now,
          }
        : admin
    );
  return [...listed, ...others];
}

/** Adds a UnitAdmin, or gives one who was revoked earlier their access back. */
export function addUnitAdmin(
  admins: EmbeddedUnitAdminRecord[],
  input: AddUnitAdminInput,
  stamp: UnitChangeStamp
): EmbeddedUnitAdminRecord[] {
  const email = parseEmail(input.email);
  if (!email) throw new HttpError(400, "A valid UnitAdmin email address is required.");
  const yvUserId = parseYvUserId(input.yvUserId);
  const displayName = parseDisplayName(input.displayName) ?? email;

  const byUserId = findByUserId(admins, yvUserId);
  const index = byUserId >= 0 ? byUserId : admins.findIndex((admin) => admin.email === email);
  if (index < 0) return [...admins, newUnitAdmin({ email, yvUserId, displayName }, stamp)];

  const known = admins[index];
  if (known.status !== "REVOKED") {
    const who = byUserId >= 0 ? `Yet Vast User ID "${yvUserId}"` : `email "${email}"`;
    throw new HttpError(409, `UnitAdmin with ${who} is already assigned to this unit.`);
  }
  return replaceAt(
    admins,
    index,
    reactivated(known, { email, displayName, yvUserId: yvUserId ?? known.yvUserId }, stamp.now)
  );
}

function findUnitAdmin(
  admins: EmbeddedUnitAdminRecord[],
  target: { targetYvUserId?: string | null; targetEmail?: string | null }
): number {
  const userId = parseYvUserId(target.targetYvUserId);
  const email = typeof target.targetEmail === "string" ? target.targetEmail.trim().toLowerCase() : "";
  if (!userId && !email) {
    throw new HttpError(
      400,
      "Either targetYvUserId or targetEmail is required to identify the UnitAdmin."
    );
  }
  // An account id decides on its own; an email only names someone who has not signed in yet,
  // or whom the caller did not identify by account.
  const index = admins.findIndex((admin) =>
    userId && admin.yvUserId
      ? admin.yvUserId.toLowerCase() === userId.toLowerCase()
      : Boolean(email) && admin.email === email
  );
  if (index < 0) throw new HttpError(404, "UnitAdmin assignment not found on this unit.");
  return index;
}

export function updateUnitAdmin(
  admins: EmbeddedUnitAdminRecord[],
  input: UpdateUnitAdminInput,
  stamp: UnitChangeStamp
): EmbeddedUnitAdminRecord[] {
  if (input.status !== undefined && !STATUSES.has(input.status)) {
    throw new HttpError(400, "Invalid UnitAdmin status. Must be ACTIVE, SUSPENDED, or REVOKED.");
  }
  const email = input.email === undefined ? undefined : parseEmail(input.email);
  if (email === null) throw new HttpError(400, "Invalid UnitAdmin email address.");

  const index = findUnitAdmin(admins, input);
  if (email && admins.some((admin, i) => i !== index && admin.email === email)) {
    throw new HttpError(409, `Another UnitAdmin on this unit already uses "${email}".`);
  }
  const displayName = parseDisplayName(input.displayName);
  const current = admins[index];
  const status = input.status ?? current.status;
  const changes = { ...(email ? { email } : {}), ...(displayName ? { displayName } : {}) };
  return replaceAt(
    admins,
    index,
    status === "ACTIVE"
      ? reactivated(current, changes, stamp.now)
      : {
          ...current,
          ...changes,
          status,
          updatedAt: stamp.now,
          ...(status === "REVOKED"
            ? {
                revokedAt: stamp.now,
                revocationReason: input.revocationReason?.trim() || "Revoked by VMVAdmin",
              }
            : {}),
        }
  );
}

export function removeUnitAdmin(
  admins: EmbeddedUnitAdminRecord[],
  target: { targetYvUserId?: string | null; targetEmail?: string | null }
): EmbeddedUnitAdminRecord[] {
  const index = findUnitAdmin(admins, target);
  return admins.filter((_, i) => i !== index);
}
