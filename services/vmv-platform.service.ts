import crypto from "crypto";
import { getUnitDataPlane, getVmvControlPlaneStore } from "@/lib/db";
import { assertAuthenticated, assertVmvAdmin } from "@/lib/auth/rbac";
import { revokeAllUserSessionsBefore } from "@/lib/auth/revocation";
import { isValidHexColor, validateUnitSlug } from "@/lib/vmv/slug";
import { DEFAULT_UNIT_FEATURES, toPublicUnitSummary } from "@/lib/vmv/unit-resolver";
import { generateUUID } from "@/lib/utils/uuid";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type {
  CreateUnitInput,
  PublicUnitSummary,
  SubmitUnitApplicationInput,
  UnitAdminAssignmentRecord,
  UnitAdminAssignmentStatus,
  UnitApplicationRecord,
  UnitApplicationStatus,
  UnitOperationalMetrics,
  UnitRecord,
  UpdateUnitConfigInput,
  VmvAuditLogRecord,
  VmvDashboardOverview,
  VmvPlatformSettingsRecord,
} from "@/types/vmv";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function actorInfo(actor: VastSessionUser | ServerAuthorizationContext): {
  actorUserId: string;
  actorName: string;
} {
  const user = "platformRole" in actor ? actor.user : actor;
  return {
    actorUserId: user.yvUserId,
    actorName: user.displayName || user.email || user.yvUserId,
  };
}

function createHttpError(message: string, status: number): Error {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
  return err;
}

function defaultPlatformSettings(): VmvPlatformSettingsRecord {
  return {
    id: "vmv_platform_settings",
    platformName: "VastMatchesVerse",
    applicationsOpen: true,
    defaultFeatures: { ...DEFAULT_UNIT_FEATURES },
    updatedAt: new Date().toISOString(),
  };
}

export class VmvPlatformService {
  private get store() {
    return getVmvControlPlaneStore();
  }

  private async logAudit(params: {
    actor: VastSessionUser | ServerAuthorizationContext;
    action: string;
    targetType: VmvAuditLogRecord["targetType"];
    targetId: string;
    summary: string;
    unitId?: string;
    unitSlug?: string;
  }): Promise<void> {
    const { actorUserId, actorName } = actorInfo(params.actor);
    await this.store.appendAuditLog({
      id: generateUUID(),
      action: params.action,
      actorUserId,
      actorName,
      targetType: params.targetType,
      targetId: params.targetId,
      ...(params.unitId ? { unitId: params.unitId } : {}),
      ...(params.unitSlug ? { unitSlug: params.unitSlug } : {}),
      summary: params.summary,
      createdAt: new Date().toISOString(),
    });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Platform Settings
  // ───────────────────────────────────────────────────────────────────────────

  async getPlatformSettings(): Promise<VmvPlatformSettingsRecord> {
    return (await this.store.getPlatformSettings()) ?? defaultPlatformSettings();
  }

  async updatePlatformSettings(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: Partial<Omit<VmvPlatformSettingsRecord, "id" | "updatedAt" | "updatedBy">>
  ): Promise<VmvPlatformSettingsRecord> {
    assertVmvAdmin(adminActor);
    const existing = await this.getPlatformSettings();
    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();

    const platformName =
      typeof input.platformName === "string" && input.platformName.trim()
        ? input.platformName.trim().slice(0, 80)
        : existing.platformName;

    const supportEmail =
      input.supportEmail !== undefined
        ? input.supportEmail.trim() || undefined
        : existing.supportEmail;

    if (supportEmail && !EMAIL_REGEX.test(supportEmail)) {
      throw createHttpError("Please enter a valid support email address.", 400);
    }

    const updated: VmvPlatformSettingsRecord = {
      id: "vmv_platform_settings",
      platformName,
      ...(supportEmail ? { supportEmail } : {}),
      ...(input.supportPhone !== undefined
        ? input.supportPhone.trim()
          ? { supportPhone: input.supportPhone.trim() }
          : {}
        : existing.supportPhone
          ? { supportPhone: existing.supportPhone }
          : {}),
      applicationsOpen:
        typeof input.applicationsOpen === "boolean"
          ? input.applicationsOpen
          : existing.applicationsOpen,
      defaultFeatures: {
        ...existing.defaultFeatures,
        ...(input.defaultFeatures ?? {}),
      },
      updatedAt: now,
      updatedBy: actorUserId,
    };

    await this.store.savePlatformSettings(updated);
    await this.logAudit({
      actor: adminActor,
      action: "PLATFORM_SETTINGS_UPDATED",
      targetType: "PLATFORM_SETTINGS",
      targetId: "vmv_platform_settings",
      summary: `Updated platform settings (${updated.platformName})`,
    });

    return updated;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Unit Applications (Submit -> Under Review -> Approved/Rejected -> Active)
  // ───────────────────────────────────────────────────────────────────────────

  async submitUnitApplication(
    user: VastSessionUser,
    input: SubmitUnitApplicationInput
  ): Promise<UnitApplicationRecord> {
    assertAuthenticated(user);
    const settings = await this.getPlatformSettings();
    if (!settings.applicationsOpen) {
      throw createHttpError("New unit applications are currently closed.", 403);
    }

    const proposedName = input.proposedName?.trim();
    if (!proposedName || proposedName.length < 3 || proposedName.length > 80) {
      throw createHttpError("Unit name must be between 3 and 80 characters.", 400);
    }

    const slugCheck = validateUnitSlug(input.proposedSlug || proposedName);
    if (!slugCheck.valid) {
      throw createHttpError(slugCheck.error || "Invalid unit slug.", 400);
    }

    const existingUnit = await this.store.getUnitBySlug(slugCheck.slug);
    if (existingUnit) {
      throw createHttpError(
        `The requested URL slug "${slugCheck.slug}" is already in use. Please choose another.`,
        409
      );
    }

    const contactPhone = input.contactPhone?.trim();
    if (!contactPhone || contactPhone.replace(/\D/g, "").length < 7) {
      throw createHttpError("Please provide a valid contact phone number.", 400);
    }

    const applicantEmail = (user.email || "").trim().toLowerCase();
    if (!applicantEmail) {
      throw createHttpError("A verified email address is required to apply for a unit.", 400);
    }

    const now = new Date().toISOString();
    const application: UnitApplicationRecord = {
      applicationId: `APP_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      proposedName,
      proposedDisplayName: input.proposedDisplayName?.trim() || proposedName,
      proposedSlug: slugCheck.slug,
      applicantUserId: user.yvUserId,
      applicantName: user.displayName || applicantEmail || user.yvUserId,
      applicantEmail,
      contactPhone,
      ...(input.organizationName?.trim() ? { organizationName: input.organizationName.trim() } : {}),
      ...(input.communityOrRegion?.trim() ? { communityOrRegion: input.communityOrRegion.trim() } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 1000) } : {}),
      status: "SUBMITTED",
      submittedAt: now,
      updatedAt: now,
    };

    await this.store.saveApplication(application);
    await this.logAudit({
      actor: user,
      action: "UNIT_APPLICATION_SUBMITTED",
      targetType: "APPLICATION",
      targetId: application.applicationId,
      unitSlug: application.proposedSlug,
      summary: `Submitted unit application for "${application.proposedDisplayName}" (/${application.proposedSlug})`,
    });

    return application;
  }

  async listOwnApplications(user: VastSessionUser): Promise<UnitApplicationRecord[]> {
    assertAuthenticated(user);
    return this.store.listApplicationsByApplicant(user.yvUserId);
  }

  async listApplications(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    status?: UnitApplicationStatus
  ): Promise<UnitApplicationRecord[]> {
    assertVmvAdmin(adminActor);
    return this.store.listApplications(status);
  }

  async getApplicationById(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    applicationId: string
  ): Promise<UnitApplicationRecord> {
    assertVmvAdmin(adminActor);
    const app = await this.store.getApplicationById(applicationId);
    if (!app) {
      throw createHttpError("Unit application not found.", 404);
    }
    return app;
  }

  async reviewApplication(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    applicationId: string,
    input: {
      action: "MARK_UNDER_REVIEW" | "APPROVE" | "REJECT" | "ACTIVATE";
      slug?: string;
      name?: string;
      displayName?: string;
      unitAdminEmail?: string;
      unitAdminUserId?: string;
      unitAdminName?: string;
      activateUnit?: boolean;
      reviewNotes?: string;
      rejectionReason?: string;
    }
  ): Promise<{ application: UnitApplicationRecord; unit?: UnitRecord; assignment?: UnitAdminAssignmentRecord }> {
    assertVmvAdmin(adminActor);
    const app = await this.store.getApplicationById(applicationId);
    if (!app) {
      throw createHttpError("Unit application not found.", 404);
    }

    const { actorUserId, actorName } = actorInfo(adminActor);
    const now = new Date().toISOString();

    if (input.action === "MARK_UNDER_REVIEW") {
      if (app.status !== "SUBMITTED") {
        throw createHttpError(`Only SUBMITTED applications can move to UNDER_REVIEW (current: ${app.status}).`, 409);
      }
      const updated: UnitApplicationRecord = {
        ...app,
        status: "UNDER_REVIEW",
        reviewedByUserId: actorUserId,
        reviewedByName: actorName,
        ...(input.reviewNotes?.trim() ? { reviewNotes: input.reviewNotes.trim() } : {}),
        updatedAt: now,
      };
      await this.store.saveApplication(updated);
      await this.logAudit({
        actor: adminActor,
        action: "UNIT_APPLICATION_UNDER_REVIEW",
        targetType: "APPLICATION",
        targetId: app.applicationId,
        unitSlug: app.proposedSlug,
        summary: `Marked application "${app.proposedDisplayName}" under review`,
      });
      return { application: updated };
    }

    if (input.action === "REJECT") {
      if (app.status === "ACTIVE" || app.status === "APPROVED" || app.status === "REJECTED") {
        throw createHttpError(`Cannot reject application in status ${app.status}.`, 409);
      }
      const reason = input.rejectionReason?.trim() || input.reviewNotes?.trim();
      if (!reason) {
        throw createHttpError("A rejection reason is required.", 400);
      }
      const updated: UnitApplicationRecord = {
        ...app,
        status: "REJECTED",
        reviewedByUserId: actorUserId,
        reviewedByName: actorName,
        reviewedAt: now,
        rejectionReason: reason,
        ...(input.reviewNotes?.trim() ? { reviewNotes: input.reviewNotes.trim() } : {}),
        updatedAt: now,
      };
      await this.store.saveApplication(updated);
      await this.logAudit({
        actor: adminActor,
        action: "UNIT_APPLICATION_REJECTED",
        targetType: "APPLICATION",
        targetId: app.applicationId,
        unitSlug: app.proposedSlug,
        summary: `Rejected unit application "${app.proposedDisplayName}": ${reason}`,
      });
      return { application: updated };
    }

    if (input.action === "APPROVE") {
      if (app.status !== "SUBMITTED" && app.status !== "UNDER_REVIEW") {
        throw createHttpError(`Only SUBMITTED or UNDER_REVIEW applications can be approved (current: ${app.status}).`, 409);
      }

      const targetSlug = input.slug?.trim() || app.proposedSlug;
      const targetName = input.name?.trim() || app.proposedName;
      const targetDisplayName = input.displayName?.trim() || app.proposedDisplayName || targetName;
      const adminEmail = (input.unitAdminEmail?.trim() || app.applicantEmail).toLowerCase();
      const adminUserId =
        input.unitAdminUserId?.trim() ||
        (adminEmail === app.applicantEmail.toLowerCase() ? app.applicantUserId : null);
      const adminName =
        input.unitAdminName?.trim() ||
        (adminEmail === app.applicantEmail.toLowerCase() ? app.applicantName : adminEmail);

      const { unit, assignment } = await this.createUnitInternal(adminActor, {
        name: targetName,
        displayName: targetDisplayName,
        slug: targetSlug,
        contactEmail: adminEmail,
        contactPhone: app.contactPhone,
        location: app.communityOrRegion,
        description: app.notes,
        initialUnitAdminEmail: adminEmail,
        ...(adminUserId ? { initialUnitAdminUserId: adminUserId } : {}),
        initialUnitAdminName: adminName,
        activateImmediately: Boolean(input.activateUnit),
        applicationId: app.applicationId,
      });

      const finalAppStatus: UnitApplicationStatus = input.activateUnit ? "ACTIVE" : "APPROVED";
      const updatedApp: UnitApplicationRecord = {
        ...app,
        status: finalAppStatus,
        allocatedUnitId: unit.unitId,
        allocatedSlug: unit.slug,
        assignedUnitAdminEmail: adminEmail,
        ...(adminUserId ? { assignedUnitAdminUserId: adminUserId } : {}),
        reviewedByUserId: actorUserId,
        reviewedByName: actorName,
        reviewedAt: now,
        ...(input.activateUnit ? { activatedAt: now } : {}),
        ...(input.reviewNotes?.trim() ? { reviewNotes: input.reviewNotes.trim() } : {}),
        updatedAt: now,
      };
      await this.store.saveApplication(updatedApp);
      await this.logAudit({
        actor: adminActor,
        action: input.activateUnit
          ? "UNIT_APPLICATION_APPROVED_AND_ACTIVATED"
          : "UNIT_APPLICATION_APPROVED",
        targetType: "APPLICATION",
        targetId: app.applicationId,
        unitId: unit.unitId,
        unitSlug: unit.slug,
        summary: `${input.activateUnit ? "Approved and activated" : "Approved"} unit "${unit.displayName}" (/${unit.slug})`,
      });

      return { application: updatedApp, unit, assignment };
    }

    if (input.action === "ACTIVATE") {
      if (app.status !== "APPROVED" || !app.allocatedUnitId) {
        throw createHttpError("Only APPROVED applications with an allocated unit can be activated.", 409);
      }
      const activatedUnit = await this.updateUnitConfig(adminActor, app.allocatedUnitId, {
        status: "ACTIVE",
      });
      const updatedApp: UnitApplicationRecord = {
        ...app,
        status: "ACTIVE",
        activatedAt: now,
        updatedAt: now,
      };
      await this.store.saveApplication(updatedApp);
      await this.logAudit({
        actor: adminActor,
        action: "UNIT_APPLICATION_ACTIVATED",
        targetType: "APPLICATION",
        targetId: app.applicationId,
        unitId: activatedUnit.unitId,
        unitSlug: activatedUnit.slug,
        summary: `Activated unit "${activatedUnit.displayName}" from approved application`,
      });
      return { application: updatedApp, unit: activatedUnit };
    }

    throw createHttpError(`Unsupported application action: ${String(input.action)}`, 400);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Unit Creation, Listing & Configuration
  // ───────────────────────────────────────────────────────────────────────────

  private async createUnitInternal(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: CreateUnitInput & { applicationId?: string; allowLegacyDefaultSlug?: boolean }
  ): Promise<{ unit: UnitRecord; assignment?: UnitAdminAssignmentRecord }> {
    const name = input.name?.trim();
    if (!name || name.length < 2 || name.length > 80) {
      throw createHttpError("Unit name must be between 2 and 80 characters.", 400);
    }
    const displayName = input.displayName?.trim() || name;

    const slugRes = validateUnitSlug(input.slug || name, {
      allowLegacyDefaultSlug: input.allowLegacyDefaultSlug,
    });
    if (!slugRes.valid) {
      throw createHttpError(slugRes.error || "Invalid unit slug.", 400);
    }

    if (input.theme?.primaryColor && !isValidHexColor(input.theme.primaryColor)) {
      throw createHttpError("Primary theme color must be a valid 6-digit hex color (e.g. #4B0084).", 400);
    }
    if (input.theme?.accentColor && !isValidHexColor(input.theme.accentColor)) {
      throw createHttpError("Accent theme color must be a valid 6-digit hex color (e.g. #FFFF11).", 400);
    }

    const settings = await this.getPlatformSettings();
    const { actorUserId } = actorInfo(adminActor);
    const now = new Date().toISOString();
    const unitId = `unit_${slugRes.slug}_${crypto.randomBytes(4).toString("hex")}`;

    const unit: UnitRecord = {
      unitId,
      slug: slugRes.slug,
      name,
      displayName,
      ...(input.logoUrl?.trim() ? { logoUrl: input.logoUrl.trim() } : {}),
      ...(input.contactEmail?.trim() ? { contactEmail: input.contactEmail.trim().toLowerCase() } : {}),
      ...(input.contactPhone?.trim() ? { contactPhone: input.contactPhone.trim() } : {}),
      ...(input.location?.trim() ? { location: input.location.trim() } : {}),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      status: input.activateImmediately ? "ACTIVE" : "PENDING_SETUP",
      theme: {
        ...(input.theme?.primaryColor ? { primaryColor: input.theme.primaryColor.trim() } : {}),
        ...(input.theme?.accentColor ? { accentColor: input.theme.accentColor.trim() } : {}),
        ...(input.theme?.tagline?.trim() ? { tagline: input.theme.tagline.trim() } : {}),
      },
      features: {
        ...settings.defaultFeatures,
        ...(input.features ?? {}),
      },
      dataStoreConfig: {
        mode: input.dataStoreConfig?.mode ?? "unit_scoped_firestore",
        ...(input.dataStoreConfig?.firebaseProjectId?.trim()
          ? { firebaseProjectId: input.dataStoreConfig.firebaseProjectId.trim() }
          : {}),
        ...(input.dataStoreConfig?.firebaseDatabaseId?.trim()
          ? { firebaseDatabaseId: input.dataStoreConfig.firebaseDatabaseId.trim() }
          : {}),
        ...(input.dataStoreConfig?.credentialsEnvKey?.trim()
          ? { credentialsEnvKey: input.dataStoreConfig.credentialsEnvKey.trim() }
          : {}),
        ...(input.dataStoreConfig?.storageBucket?.trim()
          ? { storageBucket: input.dataStoreConfig.storageBucket.trim() }
          : {}),
        ...(input.dataStoreConfig?.githubRepoName?.trim()
          ? { githubRepoName: input.dataStoreConfig.githubRepoName.trim() }
          : {}),
        provisioningStatus:
          input.dataStoreConfig?.provisioningStatus ??
          (input.dataStoreConfig?.mode === "dedicated_firebase_app" ? "MANUAL_CONFIG" : "READY"),
      },
      ...(input.applicationId ? { applicationId: input.applicationId } : {}),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actorUserId,
      ...(input.activateImmediately ? { activatedAt: now } : {}),
    };

    const res = await this.store.createUnitAtomic(unit);
    if (!res.created || !res.unit) {
      throw createHttpError(
        res.reason === "SLUG_TAKEN"
          ? `Unit slug "${slugRes.slug}" is already allocated.`
          : "Could not create unit due to an ID conflict.",
        409
      );
    }

    // Seed initial unit config displayName in its isolated data plane
    const plane = getUnitDataPlane(res.unit);
    await plane.config.saveConfig({
      id: "vastalliance_config",
      displayName: res.unit.displayName,
      ...(res.unit.contactPhone ? { adminContactPhone: res.unit.contactPhone } : {}),
      updatedAt: now,
      updatedBy: actorUserId,
    });

    let assignment: UnitAdminAssignmentRecord | undefined;
    if (input.initialUnitAdminEmail?.trim() || input.initialUnitAdminUserId?.trim()) {
      assignment = await this.assignUnitAdmin(adminActor, {
        unitId: res.unit.unitId,
        email: input.initialUnitAdminEmail?.trim() || "",
        yvUserId: input.initialUnitAdminUserId?.trim() || null,
        displayName: input.initialUnitAdminName?.trim() || "",
      });
    }

    return { unit: res.unit, assignment };
  }

  async createUnit(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: CreateUnitInput
  ): Promise<{ unit: UnitRecord; assignment?: UnitAdminAssignmentRecord }> {
    assertVmvAdmin(adminActor);
    const result = await this.createUnitInternal(adminActor, input);
    await this.logAudit({
      actor: adminActor,
      action: "UNIT_CREATED",
      targetType: "UNIT",
      targetId: result.unit.unitId,
      unitId: result.unit.unitId,
      unitSlug: result.unit.slug,
      summary: `Created unit "${result.unit.displayName}" (/${result.unit.slug}) [${result.unit.status}]`,
    });
    return result;
  }

  async listPublicActiveUnits(): Promise<PublicUnitSummary[]> {
    const units = await this.store.listUnits();
    return units.filter((u) => u.status === "ACTIVE").map(toPublicUnitSummary);
  }

  async computeUnitOperationalMetrics(unit: UnitRecord): Promise<UnitOperationalMetrics> {
    const plane = getUnitDataPlane(unit);
    const [profileStats, seekers, seekerSubs, assignments] = await Promise.all([
      plane.profiles.getStats(false),
      plane.seekers.listSeekers(),
      plane.seekerSubmissions.listAllSubmissions("PENDING_REVIEW", false),
      this.store.listUnitAdminAssignments({ unitId: unit.unitId, status: "ACTIVE" }),
    ]);

    return {
      unitId: unit.unitId,
      slug: unit.slug,
      totalProfiles: profileStats.totalProfiles,
      verifiedProfiles: profileStats.verifiedProfiles,
      pendingProfiles: profileStats.pendingProfiles,
      totalSeekers: seekers.length,
      pendingSeekerSubmissions: seekerSubs.length,
      activeUnitAdminCount: assignments.length,
    };
  }

  async listUnitsWithMetrics(
    adminActor: VastSessionUser | ServerAuthorizationContext
  ): Promise<Array<{
    unit: UnitRecord;
    metrics: UnitOperationalMetrics;
    unitAdmins: UnitAdminAssignmentRecord[];
  }>> {
    assertVmvAdmin(adminActor);
    const [units, allAssignments] = await Promise.all([
      this.store.listUnits(),
      this.store.listUnitAdminAssignments(),
    ]);

    return Promise.all(
      units.map(async (unit) => {
        const metrics = await this.computeUnitOperationalMetrics(unit);
        const unitAdmins = allAssignments.filter((a) => a.unitId === unit.unitId);
        return { unit, metrics, unitAdmins };
      })
    );
  }

  async getUnitDetail(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string
  ): Promise<{
    unit: UnitRecord;
    metrics: UnitOperationalMetrics;
    unitAdmins: UnitAdminAssignmentRecord[];
    recentLogs: VmvAuditLogRecord[];
  }> {
    assertVmvAdmin(adminActor);
    const unit = await this.store.getUnitById(unitId);
    if (!unit) {
      throw createHttpError("Unit not found.", 404);
    }

    const [metrics, unitAdmins, allLogs] = await Promise.all([
      this.computeUnitOperationalMetrics(unit),
      this.store.listUnitAdminAssignments({ unitId: unit.unitId }),
      this.store.listAuditLogs(50),
    ]);

    const recentLogs = allLogs.filter(
      (l) => l.unitId === unit.unitId || l.targetId === unit.unitId
    );

    return { unit, metrics, unitAdmins, recentLogs };
  }

  async updateUnitConfig(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    unitId: string,
    input: UpdateUnitConfigInput
  ): Promise<UnitRecord> {
    assertVmvAdmin(adminActor);

    if (input.theme?.primaryColor && !isValidHexColor(input.theme.primaryColor)) {
      throw createHttpError("Primary theme color must be a valid 6-digit hex color.", 400);
    }
    if (input.theme?.accentColor && !isValidHexColor(input.theme.accentColor)) {
      throw createHttpError("Accent theme color must be a valid 6-digit hex color.", 400);
    }
    if (input.contactEmail !== undefined && input.contactEmail.trim() && !EMAIL_REGEX.test(input.contactEmail.trim())) {
      throw createHttpError("Please provide a valid contact email.", 400);
    }

    const now = new Date().toISOString();
    const { actorUserId } = actorInfo(adminActor);

    const updated = await this.store.updateUnit(unitId, (existing) => {
      let nextSlug = existing.slug;
      if (input.slug !== undefined && input.slug.trim().toLowerCase() !== existing.slug) {
        const slugRes = validateUnitSlug(input.slug, {
          allowLegacyDefaultSlug: existing.isLegacyDefaultUnit,
        });
        if (!slugRes.valid) {
          throw createHttpError(slugRes.error || "Invalid unit slug.", 400);
        }
        nextSlug = slugRes.slug;
      }

      const nextName =
        input.name !== undefined && input.name.trim() ? input.name.trim() : existing.name;
      const nextDisplayName =
        input.displayName !== undefined && input.displayName.trim()
          ? input.displayName.trim()
          : existing.displayName;
      const nextStatus = input.status ?? existing.status;

      const next: UnitRecord = {
        ...existing,
        name: nextName,
        displayName: nextDisplayName,
        slug: nextSlug,
        ...(input.logoUrl !== undefined
          ? input.logoUrl.trim()
            ? { logoUrl: input.logoUrl.trim() }
            : {}
          : existing.logoUrl
            ? { logoUrl: existing.logoUrl }
            : {}),
        ...(input.contactEmail !== undefined
          ? input.contactEmail.trim()
            ? { contactEmail: input.contactEmail.trim().toLowerCase() }
            : {}
          : existing.contactEmail
            ? { contactEmail: existing.contactEmail }
            : {}),
        ...(input.contactPhone !== undefined
          ? input.contactPhone.trim()
            ? { contactPhone: input.contactPhone.trim() }
            : {}
          : existing.contactPhone
            ? { contactPhone: existing.contactPhone }
            : {}),
        ...(input.location !== undefined
          ? input.location.trim()
            ? { location: input.location.trim() }
            : {}
          : existing.location
            ? { location: existing.location }
            : {}),
        ...(input.description !== undefined
          ? input.description.trim()
            ? { description: input.description.trim() }
            : {}
          : existing.description
            ? { description: existing.description }
            : {}),
        status: nextStatus,
        ...(nextStatus === "ACTIVE" && !existing.activatedAt ? { activatedAt: now } : {}),
        ...(nextStatus === "SUSPENDED"
          ? {
              suspendedAt: now,
              suspensionReason: input.suspensionReason?.trim() || existing.suspensionReason || "Suspended by VMVAdmin",
            }
          : {}),
        theme: {
          ...existing.theme,
          ...(input.theme ?? {}),
        },
        features: {
          ...existing.features,
          ...(input.features ?? {}),
        },
        dataStoreConfig: {
          ...existing.dataStoreConfig,
          ...(input.dataStoreConfig ?? {}),
        },
        updatedAt: now,
      };

      if (input.logoUrl !== undefined && !input.logoUrl.trim()) delete next.logoUrl;
      if (input.contactEmail !== undefined && !input.contactEmail.trim()) delete next.contactEmail;
      if (input.contactPhone !== undefined && !input.contactPhone.trim()) delete next.contactPhone;
      if (input.location !== undefined && !input.location.trim()) delete next.location;
      if (input.description !== undefined && !input.description.trim()) delete next.description;
      if (nextStatus === "ACTIVE") {
        delete next.suspendedAt;
        delete next.suspensionReason;
      }

      return { updated: next };
    });

    // Keep unit's isolated display config synchronized with VMV displayName/contactPhone updates
    const plane = getUnitDataPlane(updated);
    const unitCfg = await plane.config.getConfig();
    await plane.config.saveConfig({
      id: "vastalliance_config",
      ...(unitCfg ?? {}),
      displayName: updated.displayName,
      ...(updated.contactPhone !== undefined
        ? { adminContactPhone: updated.contactPhone }
        : unitCfg?.adminContactPhone
          ? { adminContactPhone: unitCfg.adminContactPhone }
          : {}),
      updatedAt: now,
      updatedBy: actorUserId,
    });

    await this.logAudit({
      actor: adminActor,
      action:
        input.status === "SUSPENDED"
          ? "UNIT_SUSPENDED"
          : input.status === "ACTIVE"
            ? "UNIT_ACTIVATED"
            : "UNIT_UPDATED",
      targetType: "UNIT",
      targetId: updated.unitId,
      unitId: updated.unitId,
      unitSlug: updated.slug,
      summary: `Updated configuration for unit "${updated.displayName}" (/${updated.slug}) [${updated.status}]`,
    });

    return updated;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // UnitAdmin Management
  // ───────────────────────────────────────────────────────────────────────────

  async listUnitAdmins(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    filter?: { unitId?: string; status?: UnitAdminAssignmentStatus }
  ): Promise<UnitAdminAssignmentRecord[]> {
    assertVmvAdmin(adminActor);
    return this.store.listUnitAdminAssignments(filter);
  }

  async assignUnitAdmin(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    input: {
      unitId: string;
      email: string;
      yvUserId?: string | null;
      displayName?: string;
    }
  ): Promise<UnitAdminAssignmentRecord> {
    assertVmvAdmin(adminActor);

    const unit = await this.store.getUnitById(input.unitId);
    if (!unit) {
      throw createHttpError("Target unit not found.", 404);
    }

    const email = input.email?.trim().toLowerCase() || "";
    const yvUserId = input.yvUserId?.trim() || null;

    if (!email && !yvUserId) {
      throw createHttpError("Provide either a UnitAdmin email address or Yet Vast user ID.", 400);
    }
    if (email && !EMAIL_REGEX.test(email)) {
      throw createHttpError("Please enter a valid UnitAdmin email address.", 400);
    }

    const existing = await this.store.listUnitAdminAssignments({ unitId: unit.unitId });
    const match = existing.find(
      (a) =>
        (yvUserId && a.yvUserId && a.yvUserId.toLowerCase() === yvUserId.toLowerCase()) ||
        (email && a.email.toLowerCase() === email)
    );

    const { actorUserId, actorName } = actorInfo(adminActor);
    const now = new Date().toISOString();

    const record: UnitAdminAssignmentRecord = match
      ? {
          ...match,
          unitSlug: unit.slug,
          yvUserId: yvUserId ?? match.yvUserId,
          email: email || match.email,
          displayName: input.displayName?.trim() || match.displayName || email || yvUserId || "UnitAdmin",
          status: "ACTIVE",
          assignedByUserId: actorUserId,
          assignedByName: actorName,
          updatedAt: now,
        }
      : {
          assignmentId: `UADM_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
          unitId: unit.unitId,
          unitSlug: unit.slug,
          yvUserId,
          email,
          displayName: input.displayName?.trim() || email || yvUserId || "UnitAdmin",
          status: "ACTIVE",
          assignedByUserId: actorUserId,
          assignedByName: actorName,
          assignedAt: now,
          updatedAt: now,
        };

    if (match) {
      delete record.revokedAt;
      delete record.revocationReason;
    }

    await this.store.saveUnitAdminAssignment(record);
    await this.logAudit({
      actor: adminActor,
      action: "UNIT_ADMIN_ASSIGNED",
      targetType: "UNIT_ADMIN",
      targetId: record.assignmentId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      summary: `Assigned UnitAdmin ${record.email || record.yvUserId} to "${unit.displayName}" (/${unit.slug})`,
    });

    return record;
  }

  async updateUnitAdminAssignment(
    adminActor: VastSessionUser | ServerAuthorizationContext,
    assignmentId: string,
    input: {
      action: "SUSPEND" | "REVOKE" | "REACTIVATE" | "REASSIGN";
      targetUnitId?: string;
      reason?: string;
    }
  ): Promise<UnitAdminAssignmentRecord> {
    assertVmvAdmin(adminActor);
    const existing = await this.store.getUnitAdminAssignmentById(assignmentId);
    if (!existing) {
      throw createHttpError("UnitAdmin assignment not found.", 404);
    }

    const now = new Date().toISOString();
    let updated: UnitAdminAssignmentRecord;
    let auditAction = "UNIT_ADMIN_UPDATED";
    let summary = "";

    if (input.action === "REASSIGN") {
      if (!input.targetUnitId) {
        throw createHttpError("targetUnitId is required when reassigning a UnitAdmin.", 400);
      }
      const targetUnit = await this.store.getUnitById(input.targetUnitId);
      if (!targetUnit) {
        throw createHttpError("Target unit not found.", 404);
      }
      updated = {
        ...existing,
        unitId: targetUnit.unitId,
        unitSlug: targetUnit.slug,
        status: "ACTIVE",
        updatedAt: now,
      };
      delete updated.revokedAt;
      delete updated.revocationReason;
      auditAction = "UNIT_ADMIN_REASSIGNED";
      summary = `Reassigned UnitAdmin ${existing.email || existing.yvUserId} from /${existing.unitSlug} to /${targetUnit.slug}`;
    } else if (input.action === "SUSPEND") {
      updated = {
        ...existing,
        status: "SUSPENDED",
        revocationReason: input.reason?.trim() || "Suspended by VMVAdmin",
        updatedAt: now,
      };
      if (existing.yvUserId) {
        await revokeAllUserSessionsBefore(existing.yvUserId, "unit_admin_suspended");
      }
      auditAction = "UNIT_ADMIN_SUSPENDED";
      summary = `Suspended UnitAdmin ${existing.email || existing.yvUserId} on /${existing.unitSlug}`;
    } else if (input.action === "REVOKE") {
      updated = {
        ...existing,
        status: "REVOKED",
        revokedAt: now,
        revocationReason: input.reason?.trim() || "Access revoked by VMVAdmin",
        updatedAt: now,
      };
      if (existing.yvUserId) {
        await revokeAllUserSessionsBefore(existing.yvUserId, "unit_admin_revoked");
      }
      auditAction = "UNIT_ADMIN_REVOKED";
      summary = `Revoked UnitAdmin ${existing.email || existing.yvUserId} on /${existing.unitSlug}`;
    } else if (input.action === "REACTIVATE") {
      updated = {
        ...existing,
        status: "ACTIVE",
        updatedAt: now,
      };
      delete updated.revokedAt;
      delete updated.revocationReason;
      auditAction = "UNIT_ADMIN_REACTIVATED";
      summary = `Reactivated UnitAdmin ${existing.email || existing.yvUserId} on /${existing.unitSlug}`;
    } else {
      throw createHttpError(`Unsupported action: ${String(input.action)}`, 400);
    }

    await this.store.saveUnitAdminAssignment(updated);
    await this.logAudit({
      actor: adminActor,
      action: auditAction,
      targetType: "UNIT_ADMIN",
      targetId: updated.assignmentId,
      unitId: updated.unitId,
      unitSlug: updated.unitSlug,
      summary,
    });

    return updated;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // VMVAdmin Platform Overview
  // ───────────────────────────────────────────────────────────────────────────

  async getDashboardOverview(
    adminActor: VastSessionUser | ServerAuthorizationContext
  ): Promise<VmvDashboardOverview> {
    assertVmvAdmin(adminActor);

    const [units, applications, assignments, recentActivity] = await Promise.all([
      this.store.listUnits(),
      this.store.listApplications(),
      this.store.listUnitAdminAssignments(),
      this.store.listAuditLogs(20),
    ]);

    const unitMetrics = await Promise.all(
      units.map((u) => this.computeUnitOperationalMetrics(u))
    );

    const totalSeekersAcrossUnits = unitMetrics.reduce((acc, m) => acc + m.totalSeekers, 0);
    const totalProfilesAcrossUnits = unitMetrics.reduce((acc, m) => acc + m.totalProfiles, 0);

    const pendingApps = applications.filter(
      (a) => a.status === "SUBMITTED" || a.status === "UNDER_REVIEW"
    );
    const pendingSetupUnits = units.filter((u) => u.status === "PENDING_SETUP");

    const pendingAdminActions: VmvDashboardOverview["pendingAdminActions"] = [
      ...pendingApps.map((app) => ({
        type: "UNIT_APPLICATION" as const,
        id: app.applicationId,
        title: `Review application: ${app.proposedDisplayName} (/${app.proposedSlug})`,
        subtitle: `${app.applicantName} (${app.applicantEmail}) · ${app.status}`,
        status: app.status,
        createdAt: app.submittedAt,
        href: "/vmv-admin/applications",
      })),
      ...pendingSetupUnits.map((u) => ({
        type: "UNIT_PENDING_ACTIVATION" as const,
        id: u.unitId,
        title: `Activate unit: ${u.displayName} (/${u.slug})`,
        subtitle: `Status: PENDING_SETUP`,
        status: u.status,
        createdAt: u.createdAt,
        href: `/vmv-admin/units/${encodeURIComponent(u.unitId)}`,
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      totalUnits: units.length,
      activeUnits: units.filter((u) => u.status === "ACTIVE").length,
      pendingSetupUnits: pendingSetupUnits.length,
      suspendedUnits: units.filter((u) => u.status === "SUSPENDED").length,
      archivedUnits: units.filter((u) => u.status === "ARCHIVED").length,
      totalApplications: applications.length,
      pendingApplications: pendingApps.length,
      totalUnitAdmins: assignments.length,
      activeUnitAdmins: assignments.filter((a) => a.status === "ACTIVE").length,
      totalSeekersAcrossUnits,
      totalProfilesAcrossUnits,
      pendingAdminActions,
      recentActivity,
    };
  }
}

export const vmvPlatformService = new VmvPlatformService();
