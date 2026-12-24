import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { generateUniqueProfileId } from "@/lib/profile-id/generator";
import { assertAdmin, assertAuthenticated, isSeekerRole, isUnitAdminRole } from "@/lib/auth/rbac";
import {
  AdminStats,
  CreateProfileInput,
  ProfileDetailItem,
  ProfileListQuery,
  ProfileListResult,
  ProfileRecord,
  UpdateProfileInput,
} from "@/types/profile";
import { VastSessionUser } from "@/types/user";
import { generateUUID } from "@/lib/utils/uuid";

export class ProfileService {
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).profiles;
  }

  /**
   * Creates a new profile with strict validation and server-side role enforcement.
   */
  async createProfile(
    user: VastSessionUser,
    input: CreateProfileInput,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const trimmedName = input.name?.trim();
    if (!trimmedName) {
      const err = new Error("Profile name is mandatory and cannot be empty.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    // Seeker one-profile restriction (scoped to active unit)
    if (isSeekerRole(user.role)) {
      const existing = await store.getActiveProfileByUserId(user.yvUserId);
      if (existing) {
        const err = new Error("A Match Seeker can create only one active profile.");
        (err as unknown as { status: number }).status = 409;
        throw err;
      }
    }

    // Generate unique immutable profile ID
    const profileId = await generateUniqueProfileId(trimmedName, (id) =>
      store.checkProfileIdExists(id)
    );

    const now = new Date().toISOString();
    const isAdmin = isUnitAdminRole(user.role);
    const creationSource = isAdmin
      ? user.role === "UNIT_ADMIN"
        ? "UNIT_ADMIN"
        : "ADMIN"
      : user.role === "SEEKER"
        ? "SEEKER"
        : "MATCH_SEEKER";
    const tags: string[] = isAdmin ? ["Added by Admin"] : [];

    // Filter and sanitize detail rows
    const details: ProfileDetailItem[] = (input.details || [])
      .filter((d) => d.label?.trim() && d.value?.trim())
      .map((d, idx) => ({
        id: generateUUID(),
        label: d.label.trim(),
        value: d.value.trim(),
        ...(d.section ? { section: d.section } : {}),
        sortOrder: d.sortOrder ?? idx + 1,
      }));

    const profile: ProfileRecord = {
      profileId,
      name: trimmedName,
      details,
      createdBy: user.displayName || user.email || user.yvUserId,
      createdByUserId: user.yvUserId,
      creationSource,
      createdAt: now,
      updatedAt: now,
      status: "NOT_VERIFIED",
      tags,
      moderationHistory: [],
      isDeleted: false,
    };

    await store.saveProfile(profile);
    return profile;
  }

  /**
   * Retrieves a profile by ID with strict ownership/UnitAdmin access checks.
   */
  async getProfileById(
    profileId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const profile = await store.getProfileById(profileId);
    if (!profile) {
      const err = new Error("Profile not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    // UnitAdmins can view any profile in their unit. Seekers can view ONLY their own profile.
    if (!isUnitAdminRole(user.role) && profile.createdByUserId !== user.yvUserId) {
      const err = new Error("Forbidden: You do not have permission to view this profile.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    return profile;
  }

  /**
   * Retrieves the currently authenticated Seeker's active profile within the unit.
   */
  async getOwnProfile(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord | null> {
    assertAuthenticated(user);
    return this.getStore(unit).getActiveProfileByUserId(user.yvUserId);
  }

  /**
   * Updates an existing profile preserving immutable fields.
   */
  async updateProfile(
    profileId: string,
    user: VastSessionUser,
    input: UpdateProfileInput,
    unit?: UnitDataScope | null
  ): Promise<ProfileRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const existing = await store.getProfileById(profileId);
    if (!existing) {
      const err = new Error("Profile not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (!isUnitAdminRole(user.role) && existing.createdByUserId !== user.yvUserId) {
      const err = new Error("Forbidden: You do not have permission to edit this profile.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    const trimmedName = input.name?.trim();
    if (!trimmedName) {
      const err = new Error("Profile name is mandatory and cannot be empty.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const updatedDetails: ProfileDetailItem[] = (input.details || [])
      .filter((d) => d.label?.trim() && d.value?.trim())
      .map((d, idx) => ({
        id: d.id || generateUUID(),
        label: d.label.trim(),
        value: d.value.trim(),
        ...(d.section ? { section: d.section } : {}),
        sortOrder: d.sortOrder ?? idx + 1,
      }));

    const updated: ProfileRecord = {
      ...existing,
      name: trimmedName,
      details: updatedDetails,
      updatedAt: new Date().toISOString(),
      // Preserved invariants:
      profileId: existing.profileId,
      createdBy: existing.createdBy,
      createdByUserId: existing.createdByUserId,
      creationSource: existing.creationSource,
      createdAt: existing.createdAt,
      status: existing.status,
      tags: existing.tags,
      moderationHistory: existing.moderationHistory,
      isDeleted: false,
    };

    await store.saveProfile(updated);
    return updated;
  }

  /**
   * Soft-deletes a profile with authorization checks.
   */
  async deleteProfile(
    profileId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<void> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const existing = await store.getProfileById(profileId);
    if (!existing) {
      const err = new Error("Profile not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (!isUnitAdminRole(user.role) && existing.createdByUserId !== user.yvUserId) {
      const err = new Error("Forbidden: You do not have permission to delete this profile.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    const softDeleted: ProfileRecord = {
      ...existing,
      isDeleted: true,
      deletedAt: new Date().toISOString(),
      deletedBy: user.yvUserId,
      updatedAt: new Date().toISOString(),
    };

    await store.saveProfile(softDeleted);
  }

  /**
   * UnitAdmin-only: list all profiles in unit with filters, search, and pagination.
   */
  async listProfiles(
    user: VastSessionUser,
    query: ProfileListQuery,
    unit?: UnitDataScope | null
  ): Promise<ProfileListResult> {
    assertAdmin(user);
    return this.getStore(unit).listProfiles(query);
  }

  /**
   * UnitAdmin-only: get aggregated overview statistics for the unit.
   */
  async getAdminStats(
    user: VastSessionUser,
    includeTest = false,
    unit?: UnitDataScope | null
  ): Promise<AdminStats> {
    assertAdmin(user);
    return this.getStore(unit).getStats(includeTest);
  }
}

export const profileService = new ProfileService();
