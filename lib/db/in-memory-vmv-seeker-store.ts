import {
  generateCanonicalSeekerId,
  generatePendingSeekerId,
} from "@/lib/vmv/seeker-id";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";
import {
  filterAndSortVmvSeekers,
  normalizeLoadedVmvSeeker,
  parseCreatedAtDateOrFallback,
  prepareVmvSeekerForWrite,
} from "./vmv-seeker-helpers";
import type {
  IVmvSeekerStore,
  VmvSeekerListFilter,
  VmvSeekerPendingCreateResult,
  VmvSeekerResolutionResult,
  VmvSeekerStatusUpdateResult,
} from "./vmv-seeker-types";

export interface VmvSeekersSnapshot {
  seekers: Record<string, VmvSeekerRecord>;
}

/**
 * In-memory single-collection (`vmv_seekers`) mirror strictly for unit tests and
 * non-production local runs. Never used as a production fallback.
 */
export class InMemoryVmvSeekerStore implements IVmvSeekerStore {
  private seekers = new Map<string, VmvSeekerRecord>();
  private mutexChain: Promise<void> = Promise.resolve();

  private runSerialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutexChain.then(fn, fn);
    this.mutexChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  exportSnapshot(): VmvSeekersSnapshot {
    return {
      seekers: Object.fromEntries(
        Array.from(this.seekers.entries()).map(([k, v]) => [
          k,
          JSON.parse(JSON.stringify(v)),
        ])
      ),
    };
  }

  importSnapshot(data?: Partial<VmvSeekersSnapshot> | null): void {
    this.seekers.clear();
    for (const [k, v] of Object.entries(data?.seekers || {})) {
      const normalized = normalizeLoadedVmvSeeker(k, v);
      this.seekers.set(normalized.seekerId, JSON.parse(JSON.stringify(normalized)));
    }
  }

  private findByUserAndUnit(yvUserIdNormalized: string, unitId: string): VmvSeekerRecord | null {
    for (const record of this.seekers.values()) {
      if (record.unitId === unitId && record.yvUserIdNormalized === yvUserIdNormalized) {
        return normalizeLoadedVmvSeeker(record.seekerId, record);
      }
    }
    return null;
  }

  private findByEmailAndUnit(emailNormalized: string, unitId: string): VmvSeekerRecord | null {
    for (const record of this.seekers.values()) {
      if (record.unitId === unitId && record.emailNormalized === emailNormalized) {
        return normalizeLoadedVmvSeeker(record.seekerId, record);
      }
    }
    return null;
  }

  async getSeekerById(seekerId: string): Promise<VmvSeekerRecord | null> {
    const record = this.seekers.get(seekerId);
    return record
      ? JSON.parse(JSON.stringify(normalizeLoadedVmvSeeker(seekerId, record)))
      : null;
  }

  async getSeekerByUserAndUnit(
    yvUserId: string,
    unitId: string
  ): Promise<VmvSeekerRecord | null> {
    const uidNorm = (yvUserId || "").trim().toLowerCase();
    if (!uidNorm || !unitId) return null;
    const found = this.findByUserAndUnit(uidNorm, unitId);
    return found ? JSON.parse(JSON.stringify(found)) : null;
  }

  async getSeekerByEmailAndUnit(
    emailNormalized: string,
    unitId: string
  ): Promise<VmvSeekerRecord | null> {
    const normEmail = (emailNormalized || "").trim().toLowerCase();
    if (!normEmail || !unitId) return null;
    const found = this.findByEmailAndUnit(normEmail, unitId);
    return found ? JSON.parse(JSON.stringify(found)) : null;
  }

  async listSeekersByUnit(
    unitId: string,
    filter?: VmvSeekerListFilter
  ): Promise<VmvSeekerRecord[]> {
    if (!unitId) return [];
    const matching: VmvSeekerRecord[] = [];
    for (const [id, raw] of this.seekers.entries()) {
      if (raw.unitId === unitId) {
        matching.push(JSON.parse(JSON.stringify(normalizeLoadedVmvSeeker(id, raw))));
      }
    }
    return filterAndSortVmvSeekers(matching, filter);
  }

  async resolveOrLinkOrCreateAtomic(params: {
    yvUserId: string;
    unitId: string;
    unitSlug: string;
    email: string | null;
    emailNormalized: string | null;
    emailVerified: boolean;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerResolutionResult> {
    return this.runSerialized(() => {
      const trimmedUid = params.yvUserId.trim();
      const uidNorm = trimmedUid.toLowerCase();
      const emailNorm = params.emailNormalized
        ? params.emailNormalized.trim().toLowerCase()
        : null;
      const nowIso = params.now.toISOString();

      // 1. Existing registration by verified yvUserId in this unit.
      const existingByUid = this.findByUserAndUnit(uidNorm, params.unitId);
      if (existingByUid) {
        if (existingByUid.status === "SUSPENDED") {
          return {
            ok: false,
            code: "SEEKER_SUSPENDED",
            status: 403,
            message: "Your Seeker registration in this unit is currently suspended.",
          };
        }
        if (existingByUid.status !== "ACTIVE") {
          return {
            ok: false,
            code: "SEEKER_NOT_ACTIVE",
            status: 403,
            message: "Your Seeker registration in this unit is not active.",
          };
        }

        const updated = prepareVmvSeekerForWrite({
          ...existingByUid,
          unitSlug: params.unitSlug,
          displayName:
            existingByUid.displayName ||
            (params.displayName && params.displayName.trim()
              ? params.displayName.trim()
              : null),
          lastLoginAt: nowIso,
          updatedAt: nowIso,
        });
        this.seekers.set(existingByUid.seekerId, JSON.parse(JSON.stringify(updated)));
        return {
          ok: true,
          seeker: JSON.parse(
            JSON.stringify(normalizeLoadedVmvSeeker(existingByUid.seekerId, updated))
          ),
          created: false,
          linked: false,
        };
      }

      // 2. Existing registration matching normalized email in this unit.
      if (emailNorm) {
        const existingByEmail = this.findByEmailAndUnit(emailNorm, params.unitId);
        if (existingByEmail) {
          if (existingByEmail.yvUserId !== null) {
            return {
              ok: false,
              code: "EMAIL_ALREADY_REGISTERED",
              status: 409,
              message:
                "This email address is already linked to another Seeker registration in this unit.",
            };
          }
          if (existingByEmail.status === "SUSPENDED") {
            return {
              ok: false,
              code: "SEEKER_SUSPENDED",
              status: 403,
              message: "This Seeker registration is currently suspended and cannot be linked.",
            };
          }
          if (existingByEmail.status !== "PENDING_IDENTITY") {
            return {
              ok: false,
              code: "ALREADY_LINKED",
              status: 409,
              message: "This registration is no longer eligible for identity linking.",
            };
          }
          if (params.emailVerified !== true) {
            return {
              ok: false,
              code: "EMAIL_VERIFICATION_REQUIRED",
              status: 403,
              message:
                "A verified email address from Yet Vast Auth is required to link your pending Seeker registration.",
            };
          }
          if (existingByEmail.emailNormalized !== emailNorm) {
            return {
              ok: false,
              code: "PENDING_REGISTRATION_NOT_FOUND",
              status: 403,
              message: "Verified email does not match the pending Seeker registration.",
            };
          }

          const idTimestamp = parseCreatedAtDateOrFallback(
            existingByEmail.createdAt,
            params.now
          );
          const canonicalId = generateCanonicalSeekerId(
            trimmedUid,
            params.unitId,
            idTimestamp
          );
          if (this.seekers.has(canonicalId)) {
            return {
              ok: false,
              code: "IDENTITY_ALREADY_REGISTERED",
              status: 409,
              message: "A Seeker registration with this canonical identifier already exists.",
            };
          }

          const linked = prepareVmvSeekerForWrite({
            ...existingByEmail,
            seekerId: canonicalId,
            yvUserId: trimmedUid,
            yvUserIdNormalized: uidNorm,
            unitSlug: params.unitSlug,
            displayName:
              params.displayName && params.displayName.trim()
                ? params.displayName.trim()
                : existingByEmail.displayName,
            role: "SEEKER",
            status: "ACTIVE",
            registrationSource: existingByEmail.registrationSource,
            createdAt: existingByEmail.createdAt,
            createdByYvUserId: existingByEmail.createdByYvUserId,
            linkedAt: nowIso,
            lastLoginAt: nowIso,
            updatedAt: nowIso,
            previousPendingSeekerId: existingByEmail.seekerId,
          });

          this.seekers.set(canonicalId, JSON.parse(JSON.stringify(linked)));
          this.seekers.delete(existingByEmail.seekerId);
          return {
            ok: true,
            seeker: JSON.parse(JSON.stringify(normalizeLoadedVmvSeeker(canonicalId, linked))),
            created: false,
            linked: true,
          };
        }
      }

      // 3. Self-registration.
      if (!emailNorm || !params.email) {
        return {
          ok: false,
          code: "EMAIL_REQUIRED",
          status: 400,
          message: "A valid email address from Yet Vast Auth is required to register.",
        };
      }

      const canonicalId = generateCanonicalSeekerId(trimmedUid, params.unitId, params.now);
      const existingAtId = this.seekers.get(canonicalId);
      if (existingAtId) {
        const conflicting = normalizeLoadedVmvSeeker(canonicalId, existingAtId);
        if (conflicting.yvUserIdNormalized === uidNorm && conflicting.unitId === params.unitId) {
          if (conflicting.status === "SUSPENDED") {
            return {
              ok: false,
              code: "SEEKER_SUSPENDED",
              status: 403,
              message: "Your Seeker registration in this unit is currently suspended.",
            };
          }
          return {
            ok: true,
            seeker: JSON.parse(JSON.stringify(conflicting)),
            created: false,
            linked: false,
          };
        }
        return {
          ok: false,
          code: "IDENTITY_ALREADY_REGISTERED",
          status: 409,
          message: "A conflicting Seeker registration identifier already exists.",
        };
      }

      const created = prepareVmvSeekerForWrite({
        seekerId: canonicalId,
        yvUserId: trimmedUid,
        yvUserIdNormalized: uidNorm,
        unitId: params.unitId,
        unitSlug: params.unitSlug,
        displayName:
          params.displayName && params.displayName.trim()
            ? params.displayName.trim()
            : null,
        email: params.email.trim(),
        emailNormalized: emailNorm,
        role: "SEEKER",
        status: "ACTIVE",
        registrationSource: "SELF_REGISTERED",
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: nowIso,
        createdByYvUserId: trimmedUid,
        linkedAt: nowIso,
      });

      this.seekers.set(canonicalId, JSON.parse(JSON.stringify(created)));
      return {
        ok: true,
        seeker: JSON.parse(JSON.stringify(normalizeLoadedVmvSeeker(canonicalId, created))),
        created: true,
        linked: false,
      };
    });
  }

  async createPendingSeekerAtomic(params: {
    unitId: string;
    unitSlug: string;
    email: string;
    emailNormalized: string;
    displayName: string | null;
    createdByYvUserId: string;
    now: Date;
  }): Promise<VmvSeekerPendingCreateResult> {
    return this.runSerialized(() => {
      const emailNorm = params.emailNormalized.trim().toLowerCase();
      const nowIso = params.now.toISOString();

      const existing = this.findByEmailAndUnit(emailNorm, params.unitId);
      if (existing) {
        if (existing.status === "PENDING_IDENTITY") {
          return {
            ok: false,
            code: "EMAIL_ALREADY_PENDING",
            status: 409,
            message:
              "A pending Seeker registration already exists for this email in this unit.",
          };
        }
        if (existing.status === "SUSPENDED") {
          return {
            ok: false,
            code: "EMAIL_ALREADY_SUSPENDED",
            status: 409,
            message:
              "A suspended Seeker registration already exists for this email in this unit.",
          };
        }
        return {
          ok: false,
          code: "EMAIL_ALREADY_REGISTERED",
          status: 409,
          message:
            "An active Seeker registration already exists for this email in this unit.",
        };
      }

      const pendingId = generatePendingSeekerId(emailNorm, params.unitId, params.now);
      if (this.seekers.has(pendingId)) {
        return {
          ok: false,
          code: "EMAIL_ALREADY_PENDING",
          status: 409,
          message:
            "A pending Seeker registration already exists for this email in this unit.",
        };
      }

      const record = prepareVmvSeekerForWrite({
        seekerId: pendingId,
        yvUserId: null,
        yvUserIdNormalized: null,
        unitId: params.unitId,
        unitSlug: params.unitSlug,
        displayName:
          params.displayName && params.displayName.trim()
            ? params.displayName.trim()
            : null,
        email: params.email.trim(),
        emailNormalized: emailNorm,
        role: "SEEKER",
        status: "PENDING_IDENTITY",
        registrationSource: "UNIT_ADMIN_CREATED",
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: null,
        createdByYvUserId: params.createdByYvUserId.trim(),
        linkedAt: null,
      });

      this.seekers.set(pendingId, JSON.parse(JSON.stringify(record)));
      return {
        ok: true,
        seeker: JSON.parse(JSON.stringify(normalizeLoadedVmvSeeker(pendingId, record))),
      };
    });
  }

  async updateStatusInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    action: "SUSPEND" | "REACTIVATE";
    actorYvUserId: string;
    reason?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    return this.runSerialized(() => {
      const raw = this.seekers.get(params.seekerId);
      if (!raw) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Seeker registration not found.",
        };
      }
      const existing = normalizeLoadedVmvSeeker(params.seekerId, raw);
      if (existing.unitId !== params.unitId) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Seeker registration not found in this unit.",
        };
      }

      const nowIso = params.now.toISOString();
      if (params.action === "SUSPEND") {
        if (existing.status === "SUSPENDED") {
          return {
            ok: false,
            code: "INVALID_STATUS_TRANSITION",
            status: 409,
            message: "Seeker registration is already suspended.",
          };
        }
        const updated = prepareVmvSeekerForWrite({
          ...existing,
          status: "SUSPENDED",
          suspendedAt: nowIso,
          suspendedByYvUserId: params.actorYvUserId,
          suspensionReason: params.reason?.trim() || null,
          updatedAt: nowIso,
        });
        this.seekers.set(existing.seekerId, JSON.parse(JSON.stringify(updated)));
        return {
          ok: true,
          seeker: JSON.parse(
            JSON.stringify(normalizeLoadedVmvSeeker(existing.seekerId, updated))
          ),
        };
      }

      if (existing.status !== "SUSPENDED") {
        return {
          ok: false,
          code: "INVALID_STATUS_TRANSITION",
          status: 409,
          message: "Only suspended Seeker registrations can be reactivated.",
        };
      }

      const nextStatus = existing.yvUserId ? "ACTIVE" : "PENDING_IDENTITY";
      const updated = prepareVmvSeekerForWrite({
        ...existing,
        status: nextStatus,
        reactivatedAt: nowIso,
        reactivatedByYvUserId: params.actorYvUserId,
        updatedAt: nowIso,
      });
      this.seekers.set(existing.seekerId, JSON.parse(JSON.stringify(updated)));
      return {
        ok: true,
        seeker: JSON.parse(
          JSON.stringify(normalizeLoadedVmvSeeker(existing.seekerId, updated))
        ),
      };
    });
  }

  async updateProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    displayName: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    return this.runSerialized(() => {
      const raw = this.seekers.get(params.seekerId);
      if (!raw) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Seeker registration not found.",
        };
      }
      const existing = normalizeLoadedVmvSeeker(params.seekerId, raw);
      if (existing.unitId !== params.unitId) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: Cross-unit registration update denied.",
        };
      }
      if (
        !existing.yvUserIdNormalized ||
        existing.yvUserIdNormalized !== params.yvUserId.trim().toLowerCase()
      ) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: You do not own this Seeker registration.",
        };
      }
      if (existing.status !== "ACTIVE") {
        return {
          ok: false,
          code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
          status: 403,
          message: "Only active Seeker registrations can be updated.",
        };
      }

      const updated = prepareVmvSeekerForWrite({
        ...existing,
        displayName:
          params.displayName && params.displayName.trim()
            ? params.displayName.trim()
            : null,
        updatedAt: params.now.toISOString(),
      });
      this.seekers.set(existing.seekerId, JSON.parse(JSON.stringify(updated)));
      return {
        ok: true,
        seeker: JSON.parse(
          JSON.stringify(normalizeLoadedVmvSeeker(existing.seekerId, updated))
        ),
      };
    });
  }

  async setPrimaryProfileInUnitAtomic(params: {
    seekerId: string;
    unitId: string;
    yvUserId: string;
    primaryProfileId: string | null;
    onlyIfCurrentMatches?: string | null;
    now: Date;
  }): Promise<VmvSeekerStatusUpdateResult> {
    return this.runSerialized(() => {
      const raw = this.seekers.get(params.seekerId);
      if (!raw) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Seeker registration not found.",
        };
      }
      const existing = normalizeLoadedVmvSeeker(params.seekerId, raw);
      if (existing.unitId !== params.unitId) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: Cross-unit primary profile update denied.",
        };
      }
      if (
        !existing.yvUserIdNormalized ||
        existing.yvUserIdNormalized !== params.yvUserId.trim().toLowerCase()
      ) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: You do not own this Seeker registration.",
        };
      }
      if (existing.status !== "ACTIVE") {
        return {
          ok: false,
          code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
          status: 403,
          message: "Only active Seeker registrations can update their primary profile.",
        };
      }

      const currentPrimary = existing.primaryProfileId ?? null;
      if (
        params.onlyIfCurrentMatches !== undefined &&
        currentPrimary !== params.onlyIfCurrentMatches
      ) {
        // CAS mismatch: preserve the concurrent update instead of overwriting it.
        return {
          ok: true,
          seeker: JSON.parse(JSON.stringify(existing)),
        };
      }

      const nowIso = params.now.toISOString();
      const updated = prepareVmvSeekerForWrite({
        ...existing,
        primaryProfileId: params.primaryProfileId,
        primaryProfileUpdatedAt: nowIso,
        updatedAt: nowIso,
      });
      this.seekers.set(existing.seekerId, JSON.parse(JSON.stringify(updated)));
      return {
        ok: true,
        seeker: JSON.parse(
          JSON.stringify(normalizeLoadedVmvSeeker(existing.seekerId, updated))
        ),
      };
    });
  }

  async updateSharePreferencesInUnitAtomic(
    params: Parameters<IVmvSeekerStore["updateSharePreferencesInUnitAtomic"]>[0]
  ): Promise<VmvSeekerStatusUpdateResult> {
    return this.runSerialized(() => {
      const raw = this.seekers.get(params.seekerId);
      if (!raw) {
        return {
          ok: false,
          code: "SEEKER_NOT_FOUND",
          status: 404,
          message: "Seeker registration not found.",
        };
      }
      const existing = normalizeLoadedVmvSeeker(params.seekerId, raw);
      if (existing.unitId !== params.unitId) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: Cross-unit preference update denied.",
        };
      }
      if (
        !existing.yvUserIdNormalized ||
        existing.yvUserIdNormalized !== params.yvUserId.trim().toLowerCase()
      ) {
        return {
          ok: false,
          code: "CROSS_UNIT_ACCESS_DENIED",
          status: 403,
          message: "Forbidden: You do not own this Seeker registration.",
        };
      }
      if (existing.status !== "ACTIVE") {
        return {
          ok: false,
          code: existing.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE",
          status: 403,
          message: "Only active Seeker registrations can update share preferences.",
        };
      }

      const nowIso = params.now.toISOString();
      const updated = prepareVmvSeekerForWrite({
        ...existing,
        shareProfilePreferences: params.preferences,
        updatedAt: nowIso,
      });
      this.seekers.set(existing.seekerId, JSON.parse(JSON.stringify(updated)));
      return {
        ok: true,
        seeker: JSON.parse(
          JSON.stringify(normalizeLoadedVmvSeeker(existing.seekerId, updated))
        ),
      };
    });
  }

  async clearAll(): Promise<void> {
    this.seekers.clear();
  }
}
