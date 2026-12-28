import { assertAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import type { ProfileRecord, ProfileStatus } from "@/types/profile";
import type { VastSessionUser } from "@/types/user";

export class ModerationService {
  /** UnitAdmin-only: changes a directory profile's status and records who did it. */
  async changeStatus(
    profileId: string,
    adminUser: VastSessionUser,
    newStatus: ProfileStatus,
    reason?: string,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    assertAdmin(adminUser);
    const store = getUnitDataPlane(unit).profiles;
    const existing = await store.getProfileById(profileId);
    if (!existing) throw new HttpError(404, "Profile not found.");

    const tags = existing.tags.filter(
      (tag) => tag !== "Verified by Admin" && tag !== "Verified by UnitAdmin"
    );
    const now = new Date().toISOString();
    const updated: ProfileRecord = {
      ...existing,
      status: newStatus,
      tags: newStatus === "VERIFIED" ? [...tags, "Verified by Admin"] : tags,
      moderationHistory: [
        {
          action: "STATUS_CHANGE",
          actorId: adminUser.yvUserId,
          actorDisplayName: adminUser.displayName || adminUser.email || adminUser.yvUserId,
          timestamp: now,
          fromStatus: existing.status,
          toStatus: newStatus,
          reason: reason?.trim() || undefined,
        },
        ...existing.moderationHistory,
      ],
      updatedAt: now,
    };
    await store.saveProfile(updated);
    return updated;
  }
}

export const moderationService = new ModerationService();
