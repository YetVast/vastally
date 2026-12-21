import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { assertAdmin } from "@/lib/auth/rbac";
import { buildPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import { getDocumentStorage } from "@/lib/storage";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import {
  PublicUnitConfig,
  UnitConfig,
  UpdateUnitConfigInput,
} from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import { UnitRecord } from "@/types/vmv";
import {
  uploadConfigImageToGitHub,
  getGitHubContentProxyUrl,
} from "@/lib/github/github-storage";
import { isCentralStorageConfigured } from "@/lib/github/github-storage-auth";

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_CONFIG_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

export type ConfigUnitContext =
  | (UnitDataScope & { slug?: string; displayName?: string })
  | UnitRecord
  | null
  | undefined;

export class AdminConfigService {
  private getStore(unit?: ConfigUnitContext) {
    return getUnitDataPlane(unit).config;
  }

  /**
   * Returns the current unit configuration, with defaults if not set.
   */
  async getConfig(
    user: VastSessionUser,
    unit?: ConfigUnitContext
  ): Promise<UnitConfig> {
    assertAdmin(user);
    const existing = await this.getStore(unit).getConfig();
    return existing ?? this.defaultConfig(unit);
  }

  /**
   * Returns configuration for seeker onboarding consumption within the unit.
   */
  async getPublicConfig(unit?: ConfigUnitContext): Promise<PublicUnitConfig> {
    const cfg = await this.getStore(unit).getConfig();
    const fallbackDisplay =
      (unit && "displayName" in unit && unit.displayName) || "VastAlliance";
    return {
      brideSelectionImageUrl: cfg?.brideSelectionImageUrl ?? null,
      groomSelectionImageUrl: cfg?.groomSelectionImageUrl ?? null,
      adminContactPhone: cfg?.adminContactPhone?.trim() || null,
      displayName: cfg?.displayName ?? fallbackDisplay,
    };
  }

  /**
   * UnitAdmin-only: update unit selection images and contact phone settings.
   */
  async updateConfig(
    user: VastSessionUser,
    input: UpdateUnitConfigInput,
    unit?: ConfigUnitContext
  ): Promise<UnitConfig> {
    assertAdmin(user);

    if (input.displayName !== undefined) {
      const err = new Error("Unit Display Name is managed by VMVAdmin and cannot be modified here.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const store = this.getStore(unit);
    const existing = (await store.getConfig()) ?? this.defaultConfig(unit);
    const now = new Date().toISOString();
    const lockedDisplayName =
      (unit && "displayName" in unit && unit.displayName) || existing.displayName || "VastAlliance";

    let updated: UnitConfig = {
      ...existing,
      displayName: lockedDisplayName,
      updatedAt: now,
      updatedBy: user.yvUserId,
    };

    if (input.adminContactPhone !== undefined) {
      const trimmedPhone = String(input.adminContactPhone).trim();
      if (!trimmedPhone) {
        updated.adminContactPhone = undefined;
      } else {
        const parsedPhone = buildPhoneActionLinks(trimmedPhone);
        if (!parsedPhone) {
          const err = new Error("Please enter a valid UnitAdmin contact phone number (7–15 digits).");
          (err as unknown as { status: number }).status = 400;
          throw err;
        }
        updated.adminContactPhone = trimmedPhone;
      }
    }

    if (input.removeBrideSelectionImage) {
      updated = {
        ...updated,
        brideSelectionImagePath: undefined,
        brideSelectionImageStoragePath: undefined,
        brideSelectionImageUrl: undefined,
      };
    }

    if (input.removeGroomSelectionImage) {
      updated = {
        ...updated,
        groomSelectionImagePath: undefined,
        groomSelectionImageStoragePath: undefined,
        groomSelectionImageUrl: undefined,
      };
    }

    const ghConn = await getUnitDataPlane(unit).githubConnection.getConnection();
    const useGitHub = isCentralStorageConfigured() || ghConn?.status === "CONNECTED";

    const slots: Array<{
      slot: "bride" | "groom";
      label: string;
      base64?: string;
      mimeType?: string;
    }> = [
      {
        slot: "bride",
        label: "Bride selection image",
        base64: input.brideSelectionImageBase64,
        mimeType: input.brideSelectionImageMimeType,
      },
      {
        slot: "groom",
        label: "Groom selection image",
        base64: input.groomSelectionImageBase64,
        mimeType: input.groomSelectionImageMimeType,
      },
    ];

    for (const item of slots) {
      if (!item.base64 || !item.mimeType) continue;
      validateConfigImage(item.base64, item.mimeType, item.label);
      const persisted = await persistSelectionImage(
        item.slot,
        item.base64,
        item.mimeType,
        useGitHub,
        unit
      );
      if (item.slot === "bride") {
        updated = {
          ...updated,
          brideSelectionImagePath: persisted.githubPath,
          brideSelectionImageStoragePath: persisted.storagePath,
          brideSelectionImageUrl: persisted.url,
        };
      } else {
        updated = {
          ...updated,
          groomSelectionImagePath: persisted.githubPath,
          groomSelectionImageStoragePath: persisted.storagePath,
          groomSelectionImageUrl: persisted.url,
        };
      }
    }

    await store.saveConfig(updated);
    return updated;
  }

  private defaultConfig(unit?: ConfigUnitContext): UnitConfig {
    return {
      id: "vastalliance_config",
      displayName: (unit && "displayName" in unit && unit.displayName) || "VastAlliance",
      updatedAt: new Date().toISOString(),
    };
  }
}

async function persistSelectionImage(
  slot: "bride" | "groom",
  base64: string,
  mimeType: string,
  useGitHub: boolean,
  unit?: ConfigUnitContext
): Promise<{ githubPath?: string; storagePath?: string; url: string }> {
  const ext = getExtFromMime(mimeType);
  const fileName = `${slot}-selection-image${ext}`;

  if (useGitHub) {
    const githubPath = await uploadConfigImageToGitHub(fileName, base64, unit);
    return {
      githubPath,
      url: getGitHubContentProxyUrl(githubPath, unit),
    };
  }

  const storage = getDocumentStorage(unit);
  const buffer = Buffer.from(base64, "base64");
  const storagePath = await storage.saveDocument(
    buffer,
    fileName,
    mimeType,
    "config_admin"
  );
  const unitSlug =
    unit && "slug" in unit && unit.slug && unit.unitId !== DEFAULT_LEGACY_UNIT_ID
      ? unit.slug
      : null;
  return {
    storagePath,
    url: unitSlug
      ? `/api/units/${encodeURIComponent(unitSlug)}/config/image?slot=${slot}&v=${Date.now()}`
      : `/api/config/image?slot=${slot}&v=${Date.now()}`,
  };
}

function validateConfigImage(base64: string, mimeType: string, label: string) {
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    const err = new Error(`${label} must be a JPG, PNG, or WebP image.`);
    (err as unknown as { status: number }).status = 400;
    throw err;
  }
  const byteSize = Buffer.byteLength(base64, "base64");
  if (byteSize === 0 || byteSize > MAX_CONFIG_IMAGE_BYTES) {
    const err = new Error(`${label} must be between 1 byte and 5MB.`);
    (err as unknown as { status: number }).status = 400;
    throw err;
  }
}

function getExtFromMime(mimeType: string): string {
  const map: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  return map[mimeType] || ".jpg";
}

export const adminConfigService = new AdminConfigService();
