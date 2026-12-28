import { isContactDetail } from "@/lib/document-processing/mapping/detailLabels";
import { normalizeModerationStatus } from "@/lib/seeker/status";
import type {
  ProfileDetailItem,
  ProfileRecord,
  PublicProfileItem,
  PublicProfileListResult,
} from "@/types/profile";
import { Collection, equals, newestFirst, type DocumentDatabase } from "./document-db";

/** Rows the public feed never shows or searches, whatever section they were filed under. */
const SENSITIVE_LABEL =
  /\b(phones?|mobiles?|contacts?|whatsapp|tel|telephone|e-?mail|address|document url|storage path)\b/i;

function isSensitiveDetail(detail: ProfileDetailItem): boolean {
  return (
    detail.section === "contact" || SENSITIVE_LABEL.test(detail.label) || isContactDetail(detail)
  );
}

function toPublicProfile(profile: ProfileRecord): PublicProfileItem {
  const { profileId, name, tags, createdAt, updatedAt } = profile;
  const order = (detail: ProfileDetailItem) => detail.sortOrder ?? Number.MAX_SAFE_INTEGER;
  return {
    profileId,
    name,
    details: profile.details
      .filter((detail) => !isSensitiveDetail(detail))
      .sort((a, b) => order(a) - order(b)),
    tags,
    createdAt,
    updatedAt,
  };
}

/** Records of the older `profiles` directory, which also feeds the public page. */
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

  /** Verified profiles only, without contact details. */
  async listPublicProfiles(query: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PublicProfileListResult> {
    const verified = await this.profiles.find([
      equals("isDeleted", false),
      equals("status", "VERIFIED"),
    ]);
    const term = query.search?.trim().toLowerCase() ?? "";
    const visible = verified
      .filter((profile) => !profile.isTestProfile)
      .sort(newestFirst("createdAt"))
      .map(toPublicProfile)
      .filter((profile) =>
        [profile.profileId, profile.name, ...profile.details.flatMap((d) => [d.label, d.value])]
          .join("\n")
          .toLowerCase()
          .includes(term)
      );

    const page = Math.max(1, query.page || 1);
    const limit = Math.max(1, Math.min(50, query.limit || 12));
    return {
      profiles: visible.slice((page - 1) * limit, page * limit),
      total: visible.length,
      page,
      limit,
      totalPages: Math.ceil(visible.length / limit) || 1,
    };
  }

  deleteProfileById(profileId: string): Promise<void> {
    return this.profiles.delete(profileId);
  }
}
