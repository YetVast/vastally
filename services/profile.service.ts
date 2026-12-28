import { assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { generateUUID } from "@/lib/utils/uuid";
import type { ProfileDetailItem, ProfileRecord } from "@/types/profile";
import type { VastSessionUser } from "@/types/user";

/** The filled-in rows of the edit form; anything else a client sends is left out. */
function readDetails(raw: unknown): Pick<ProfileDetailItem, "id" | "label" | "value">[] {
  if (!Array.isArray(raw)) return [];
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return raw
    .filter((row): row is object => typeof row === "object" && row !== null)
    .map((row) => {
      const { id, label, value } = row as Record<string, unknown>;
      return { id: text(id), label: text(label), value: text(value) };
    })
    .filter((row) => row.label && row.value);
}

/**
 * Records of the older `profiles` directory. New candidates are stored as seekers; these records
 * can still be viewed, edited and deleted by their creator and by UnitAdmins.
 */
export class ProfileService {
  private store(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).profiles;
  }

  private async getEditableProfile(
    profileId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    assertAuthenticated(user);
    const profile = await this.store(unit).getProfileById(profileId);
    if (!profile) throw new HttpError(404, "Profile not found.");
    if (!isUnitAdminRole(user.role) && profile.createdByUserId !== user.yvUserId) {
      throw new HttpError(403, "Forbidden: You do not have permission to change this profile.");
    }
    return profile;
  }

  /** The signed-in member's own active directory profile, if any. */
  async getOwnProfile(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord | null> {
    assertAuthenticated(user);
    return this.store(unit).getActiveProfileByUserId(user.yvUserId);
  }

  async updateProfile(
    profileId: string,
    user: VastSessionUser,
    input: { name?: unknown; details?: unknown },
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    const existing = await this.getEditableProfile(profileId, user, unit);
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) throw new HttpError(400, "Profile name is mandatory and cannot be empty.");

    const sectionById = new Map(existing.details.map((d) => [d.id, d.section]));
    const updated: ProfileRecord = {
      ...existing,
      name,
      details: readDetails(input.details).map((row, index) => {
        // The edit form does not send sections, so a row keeps the one it already had.
        const section = row.id ? sectionById.get(row.id) : undefined;
        return {
          id: row.id || generateUUID(),
          label: row.label,
          value: row.value,
          ...(section ? { section } : {}),
          sortOrder: index + 1,
        };
      }),
      updatedAt: new Date().toISOString(),
      isDeleted: false,
    };
    await this.store(unit).saveProfile(updated);
    return updated;
  }

  /** Marks a profile as deleted; it disappears from every list. */
  async deleteProfile(
    profileId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<void> {
    const existing = await this.getEditableProfile(profileId, user, unit);
    const now = new Date().toISOString();
    await this.store(unit).saveProfile({
      ...existing,
      isDeleted: true,
      deletedAt: now,
      deletedBy: user.yvUserId,
      updatedAt: now,
    });
  }
}

export const profileService = new ProfileService();
