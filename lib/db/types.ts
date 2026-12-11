import {
  AdminStats,
  ProfileListQuery,
  ProfileListResult,
  ProfileRecord,
  PublicProfileListResult,
} from "@/types/profile";

export interface IProfileStore {
  saveProfile(profile: ProfileRecord): Promise<void>;
  getProfileById(profileId: string): Promise<ProfileRecord | null>;
  getActiveProfileByUserId(userId: string): Promise<ProfileRecord | null>;
  checkProfileIdExists(profileId: string): Promise<boolean>;
  listProfiles(query: ProfileListQuery): Promise<ProfileListResult>;
  listPublicProfiles(query: { search?: string; page?: number; limit?: number }): Promise<PublicProfileListResult>;
  getStats(includeTest?: boolean): Promise<AdminStats>;
  deleteProfileById?(profileId: string): Promise<void>;
  deleteTestProfiles?(): Promise<void>;
  clearAll?(): Promise<void>;
}
