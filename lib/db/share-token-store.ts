import type { ProfileShareTokenRecord } from "@/types/profile-share";
import { Collection, equals, newestFirst, type DocumentDatabase } from "./document-db";

export interface ShareTokenMutationOutcome<T = void> {
  record: ProfileShareTokenRecord;
  result?: T;
}

function normalizeToken(
  id: string,
  raw: Partial<ProfileShareTokenRecord>
): ProfileShareTokenRecord {
  const createdAt = raw.createdAt || raw.updatedAt || "1970-01-01T00:00:00.000Z";
  const { details, photoFileIds } = raw.selectedItems ?? {};
  return {
    tokenHash: raw.tokenHash || id,
    shareId: raw.shareId || "",
    unitId: raw.unitId || "",
    profileId: raw.profileId || "",
    authorUserId: raw.authorUserId || "",
    authorProfileId: raw.authorProfileId ?? null,
    scope:
      raw.scope === "VIEW_SELECTED_PROFILE" || raw.scope === "VIEW_SELECTED_PROFILE_AND_ADD_NOTES"
        ? raw.scope
        : "VIEW_PROFILE_AND_ADD_NOTES",
    status: raw.status === "REVOKED" ? "REVOKED" : "ACTIVE",
    ...(Array.isArray(details) && Array.isArray(photoFileIds)
      ? { selectedItems: { details, photoFileIds } }
      : {}),
    ...(typeof raw.showFullBirthDate === "boolean"
      ? { showFullBirthDate: raw.showFullBirthDate }
      : {}),
    expiresAt: raw.expiresAt ?? null,
    submissionCount: raw.submissionCount ?? 0,
    recentSubmissionTimestamps: raw.recentSubmissionTimestamps ?? [],
    lastUsedAt: raw.lastUsedAt ?? null,
    revokedAt: raw.revokedAt ?? null,
    revokedByUserId: raw.revokedByUserId ?? null,
    createdAt,
    updatedAt: raw.updatedAt || createdAt,
  };
}

/** Links that share one profile. Only a hash of the secret in the link is ever stored. */
export class ShareTokenStore {
  private readonly tokens: Collection<ProfileShareTokenRecord>;

  constructor(db: DocumentDatabase, prefix = "") {
    this.tokens = new Collection(db, `${prefix}profileShareTokens`, normalizeToken);
  }

  createToken(record: ProfileShareTokenRecord): Promise<void> {
    return this.tokens.save(record.tokenHash, record);
  }

  getByTokenHash(tokenHash: string): Promise<ProfileShareTokenRecord | null> {
    return this.tokens.get(tokenHash);
  }

  async listByProfile(profileId: string): Promise<ProfileShareTokenRecord[]> {
    const target = profileId.trim();
    if (!target) return [];
    const found = await this.tokens.find([equals("profileId", target)]);
    return found.sort(newestFirst("createdAt"));
  }

  updateByTokenHashAtomic<T = void>(params: {
    tokenHash: string;
    mutate: (existing: ProfileShareTokenRecord) => ShareTokenMutationOutcome<T>;
  }): Promise<ShareTokenMutationOutcome<T> | null> {
    return this.tokens.transact(async (tx) => {
      const existing = await tx.get(params.tokenHash);
      if (!existing) return null;
      const { record, result } = params.mutate(existing);
      return { record: tx.set(params.tokenHash, record), result };
    });
  }

  async deleteTokensForProfile(profileId: string): Promise<void> {
    const related = await this.listByProfile(profileId);
    await this.tokens.delete(...related.map((token) => token.tokenHash));
  }
}
