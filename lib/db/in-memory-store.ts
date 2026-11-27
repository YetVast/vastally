import {
  AdminStats,
  ProfileListQuery,
  ProfileListResult,
  ProfileRecord,
  PublicProfileItem,
  PublicProfileListResult,
} from "@/types/profile";
import { IProfileStore } from "./types";

const SENSITIVE_LABELS = new Set([
  "phone",
  "phone no",
  "phone no.",
  "phone number",
  "phone numbers",
  "mobile",
  "mobile no",
  "mobile no.",
  "mobile number",
  "contact",
  "contact no",
  "contact no.",
  "contact number",
  "contact numbers",
  "office contact",
  "work contact",
  "work phone",
  "home phone",
  "home contact",
  "alternate phone",
  "alternate contact",
  "secondary phone",
  "whatsapp",
  "whatsapp no",
  "whatsapp number",
  "email",
  "e-mail",
  "email address",
  "email id",
  "address",
  "full address",
  "residential address",
  "permanent address",
  "present address",
  "current address",
  "home address",
  "tel",
  "telephone",
  "document url",
  "storage path",
]);

function isSensitiveDetail(d: { label: string; section?: string }): boolean {
  return d.section === "contact" || SENSITIVE_LABELS.has(d.label.toLowerCase());
}

function projectPublicProfile(profile: ProfileRecord): PublicProfileItem {
  return {
    profileId: profile.profileId,
    name: profile.name,
    details: (profile.details || [])
      .filter((d) => !isSensitiveDetail(d))
      .sort((a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER))
      .map((d) => ({
        id: d.id,
        label: d.label,
        value: d.value,
        ...(d.section ? { section: d.section } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
      })),
    tags: [...profile.tags],
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export class InMemoryProfileStore implements IProfileStore {
  private profiles = new Map<string, ProfileRecord>();

  async saveProfile(profile: ProfileRecord): Promise<void> {
    // Clone to ensure immutability
    this.profiles.set(profile.profileId, JSON.parse(JSON.stringify(profile)));
  }

  async getProfileById(profileId: string): Promise<ProfileRecord | null> {
    const profile = this.profiles.get(profileId);
    if (!profile || profile.isDeleted) {
      return null;
    }
    return JSON.parse(JSON.stringify(profile));
  }

  async getActiveProfileByUserId(userId: string): Promise<ProfileRecord | null> {
    for (const profile of Array.from(this.profiles.values())) {
      if (profile.createdByUserId === userId && !profile.isDeleted && !profile.isTestProfile) {
        return JSON.parse(JSON.stringify(profile));
      }
    }
    return null;
  }

  async checkProfileIdExists(profileId: string): Promise<boolean> {
    return this.profiles.has(profileId);
  }

  async listProfiles(query: ProfileListQuery): Promise<ProfileListResult> {
    let all = Array.from(this.profiles.values()).filter(
      (p) => !p.isDeleted && (query.includeTest ? true : !p.isTestProfile)
    );

    if (query.status) {
      all = all.filter((p) => p.status === query.status);
    }

    if (query.creationSource) {
      all = all.filter((p) => p.creationSource === query.creationSource);
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      all = all.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.profileId.toLowerCase().includes(term) ||
          p.details.some((d) => d.value.toLowerCase().includes(term) || d.label.toLowerCase().includes(term))
      );
    }

    // Sort by createdAt descending
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const page = Math.max(1, query.page || 1);
    const limit = Math.max(1, Math.min(100, query.limit || 10));
    const total = all.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginated = all.slice(startIndex, startIndex + limit);

    return {
      profiles: JSON.parse(JSON.stringify(paginated)),
      total,
      page,
      limit,
      totalPages,
    };
  }

  async listPublicProfiles(query: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PublicProfileListResult> {
    // Strictly filter to VERIFIED, not deleted, and non-test profiles
    let verified = Array.from(this.profiles.values()).filter(
      (p) => !p.isDeleted && !p.isTestProfile && p.status === "VERIFIED"
    );

    if (query.search && query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      verified = verified.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.profileId.toLowerCase().includes(term) ||
          p.details.some(
            (d) =>
              !isSensitiveDetail(d) &&
              (d.value.toLowerCase().includes(term) || d.label.toLowerCase().includes(term))
          )
      );
    }

    // Sort by createdAt descending
    verified.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const page = Math.max(1, query.page || 1);
    const limit = Math.max(1, Math.min(50, query.limit || 12));
    const total = verified.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginated = verified.slice(startIndex, startIndex + limit);

    return {
      profiles: paginated.map(projectPublicProfile),
      total,
      page,
      limit,
      totalPages,
    };
  }

  async getStats(includeTest = false): Promise<AdminStats> {
    const active = Array.from(this.profiles.values()).filter(
      (p) => !p.isDeleted && (includeTest ? true : !p.isTestProfile)
    );
    let pending = 0;
    let verified = 0;
    let ignored = 0;
    let addedByAdmin = 0;
    let addedBySeeker = 0;

    for (const p of active) {
      if (p.status === "PENDING") pending++;
      else if (p.status === "VERIFIED") verified++;
      else if (p.status === "IGNORED") ignored++;

      if (p.creationSource === "ADMIN") addedByAdmin++;
      else if (p.creationSource === "MATCH_SEEKER") addedBySeeker++;
    }

    return {
      totalProfiles: active.length,
      pendingProfiles: pending,
      verifiedProfiles: verified,
      ignoredProfiles: ignored,
      addedByAdmin,
      addedBySeeker,
    };
  }

  async deleteTestProfiles(): Promise<void> {
    for (const [id, profile] of this.profiles.entries()) {
      if (profile.isTestProfile) {
        this.profiles.delete(id);
      }
    }
  }

  async clearAll(): Promise<void> {
    this.profiles.clear();
  }
}
