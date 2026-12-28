import type { AllianceRecord } from "@/types/alliance";
import { buildDeterministicAllianceId, normalizeLoadedAllianceRecord } from "./alliance-helpers";
import { Collection, contains, equals, newestFirst, type DocumentDatabase } from "./document-db";

export interface AllianceMutationOutcome<T = void> {
  alliance: AllianceRecord;
  result?: T;
}

/**
 * One record per pair of candidates: interest, contact, and each side's private notes. The record
 * id is derived from the pair, so A to B and B to A always meet in the same record.
 */
export class AllianceStore {
  private readonly alliances: Collection<AllianceRecord>;

  constructor(db: DocumentDatabase, prefix = "") {
    this.alliances = new Collection(db, `${prefix}alliances`, normalizeLoadedAllianceRecord);
  }

  getAllianceById(allianceId: string): Promise<AllianceRecord | null> {
    return this.alliances.get(allianceId);
  }

  getAllianceByProfilePair(
    unitId: string,
    profileIdA: string,
    profileIdB: string
  ): Promise<AllianceRecord | null> {
    return this.alliances.get(buildDeterministicAllianceId(unitId, profileIdA, profileIdB));
  }

  listAlliancesForProfile(profileId: string): Promise<AllianceRecord[]> {
    return this.listByParticipant("participantProfileIds", profileId);
  }

  listAlliancesForUser(userId: string): Promise<AllianceRecord[]> {
    return this.listByParticipant("participantUserIds", userId);
  }

  /** Requests for the contact details of a family without an account, not answered yet. */
  async listContactRequests(): Promise<AllianceRecord[]> {
    const requested = await this.alliances.find([
      equals("recordKind", "UNLINKED_TARGET_STATE"),
      equals("contacted", true),
    ]);
    return requested.filter((record) => !record.contactEnabled);
  }

  private async listByParticipant(
    field: "participantProfileIds" | "participantUserIds",
    id: string
  ): Promise<AllianceRecord[]> {
    const target = id.trim();
    if (!target) return [];
    const found = await this.alliances.find([contains(field, target)]);
    return found.sort(newestFirst("updatedAt"));
  }

  /** Creates or changes one record in a single step. An error thrown by `mutate` saves nothing. */
  upsertAllianceAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord | null) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T>> {
    return this.alliances.transact(async (tx) => {
      const { alliance, result } = params.mutate(await tx.get(params.allianceId));
      return { alliance: tx.set(params.allianceId, alliance), result };
    });
  }

  /** Changes an existing record in a single step; `null` when there is none. */
  updateAllianceByIdAtomic<T = void>(params: {
    allianceId: string;
    mutate: (existing: AllianceRecord) => AllianceMutationOutcome<T>;
  }): Promise<AllianceMutationOutcome<T> | null> {
    return this.alliances.transact(async (tx) => {
      const existing = await tx.get(params.allianceId);
      if (!existing) return null;
      const { alliance, result } = params.mutate(existing);
      return { alliance: tx.set(params.allianceId, alliance), result };
    });
  }

  /** What an account noted about somebody else stays when only its own candidate goes. */
  async deleteAlliancesForProfile(profileId: string): Promise<void> {
    const related = (await this.listAlliancesForProfile(profileId)).filter(
      (alliance) =>
        alliance.recordKind !== "UNLINKED_TARGET_STATE" || alliance.receiverProfileId === profileId
    );
    await this.alliances.delete(...related.map((alliance) => alliance.allianceId));
  }
}
