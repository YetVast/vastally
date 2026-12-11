import {
  AdminStats,
  ProfileListQuery,
  ProfileListResult,
  ProfileRecord,
  PublicProfileListResult,
} from "@/types/profile";
import { IProfileStore } from "./types";
import {
  computeProfileStats,
  filterAndPaginateProfiles,
  filterAndPaginatePublicProfiles,
} from "./profile-query-helpers";

export class InMemoryProfileStore implements IProfileStore {
  private profiles = new Map<string, ProfileRecord>();

  exportSnapshot(): Record<string, ProfileRecord> {
    return Object.fromEntries(
      Array.from(this.profiles.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
    );
  }

  importSnapshot(data: Record<string, ProfileRecord>): void {
    this.profiles.clear();
    for (const [k, v] of Object.entries(data || {})) {
      this.profiles.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

  async saveProfile(profile: ProfileRecord): Promise<void> {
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
    return filterAndPaginateProfiles(Array.from(this.profiles.values()), query);
  }

  async listPublicProfiles(query: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PublicProfileListResult> {
    return filterAndPaginatePublicProfiles(Array.from(this.profiles.values()), query);
  }

  async getStats(includeTest = false): Promise<AdminStats> {
    return computeProfileStats(Array.from(this.profiles.values()), includeTest);
  }

  async deleteProfileById(profileId: string): Promise<void> {
    this.profiles.delete(profileId);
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
