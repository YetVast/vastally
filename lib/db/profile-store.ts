import { normalizeModerationStatus } from "@/lib/seeker/status";
import type { ProfileRecord } from "@/types/profile";
import { Collection, equals, newestFirst, type DocumentDatabase } from "./document-db";

/** Records of the older `profiles` directory. */
export class ProfileStore {
  private readonly profiles: Collection<ProfileRecord>;

  constructor(db: DocumentDatabase, prefix = "") {
    this.profiles = new Collection<ProfileRecord>(db, `${prefix}profiles`, (id, raw) => ({
      ...(raw as ProfileRecord),
      profileId: raw.profileId || id,
      details: raw.details ?? [],
      tags: raw.tags ?? [],
      moderationHistory: raw.moderationHistory ?? [],
      status: normalizeModerationStatus(raw.status),
    }));
  }

  saveProfile(profile: ProfileRecord): Promise<void> {
    return this.profiles.save(profile.profileId, profile);
  }

  async getProfileById(profileId: string): Promise<ProfileRecord | null> {
    const profile = await this.profiles.get(profileId);
    return profile?.isDeleted ? null : profile;
  }

  async getActiveProfileByUserId(userId: string): Promise<ProfileRecord | null> {
    const own = await this.profiles.find([
      equals("createdByUserId", userId),
      equals("isDeleted", false),
    ]);
    return own.find((profile) => !profile.isTestProfile) ?? null;
  }

  /** Every profile that is not deleted, newest first. */
  async listProfiles(options: { includeTest?: boolean } = {}): Promise<ProfileRecord[]> {
    const all = await this.profiles.find([equals("isDeleted", false)]);
    return all
      .filter((profile) => options.includeTest || !profile.isTestProfile)
      .sort(newestFirst("createdAt"));
  }

  deleteProfileById(profileId: string): Promise<void> {
    return this.profiles.delete(profileId);
  }
}
