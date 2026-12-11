import { getConfigStore, getGitHubConnectionStore } from "@/lib/db";
import { assertAdmin } from "@/lib/auth/rbac";
import { buildPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import { getDocumentStorage } from "@/lib/storage";
import {
  PublicVastAllianceConfig,
  VastAllianceConfig,
  UpdateVastAllianceConfigInput,
} from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import {
  uploadConfigImageToGitHub,
  getGitHubContentProxyUrl,
} from "@/lib/github/github-storage";

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_CONFIG_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

export class AdminConfigService {
  private get store() {
    return getConfigStore();
  }

  /**
   * Returns the current VastAlliance configuration, with defaults if not set.
   */
  async getConfig(user: VastSessionUser): Promise<VastAllianceConfig> {
    assertAdmin(user);
    const existing = await this.store.getConfig();
    return existing ?? this.defaultConfig();
  }

  /**
   * Returns configuration for seeker onboarding consumption.
   * Does not require admin role – config is non-sensitive display data.
   */
  async getPublicConfig(): Promise<PublicVastAllianceConfig> {
    const cfg = await this.store.getConfig();
    return {
      brideSelectionImageUrl: cfg?.brideSelectionImageUrl ?? null,
      groomSelectionImageUrl: cfg?.groomSelectionImageUrl ?? null,
      adminContactPhone: cfg?.adminContactPhone?.trim() || null,
      displayName: cfg?.displayName ?? "VastAlliance",
    };
  }

  /**
   * Admin-only: update VastAlliance configuration images and contact settings.
   * Rejects any attempt to modify the locked displayName field.
   * Uses GitHub config storage when a connected GitHub grant is active, and falls back
   * cleanly to Firebase Storage / local private storage (`getDocumentStorage()`) otherwise.
   */
  async updateConfig(
    user: VastSessionUser,
    input: UpdateVastAllianceConfigInput
  ): Promise<VastAllianceConfig> {
    assertAdmin(user);

    if (input.displayName !== undefined) {
      const err = new Error("VastAlliance Display Name is locked and cannot be modified in this phase.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const existing = (await this.store.getConfig()) ?? this.defaultConfig();
    const now = new Date().toISOString();
    let updated: VastAllianceConfig = {
      ...existing,
      displayName: "VastAlliance",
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
          const err = new Error("Please enter a valid admin contact phone number (7–15 digits).");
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

    const ghConn = await getGitHubConnectionStore().getConnection();
    const useGitHub = ghConn?.status === "CONNECTED";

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
        useGitHub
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

    await this.store.saveConfig(updated);
    return updated;
  }

  private defaultConfig(): VastAllianceConfig {
    return {
      id: "vastalliance_config",
      displayName: "VastAlliance",
      updatedAt: new Date().toISOString(),
    };
  }
}

async function persistSelectionImage(
  slot: "bride" | "groom",
  base64: string,
  mimeType: string,
  useGitHub: boolean
): Promise<{ githubPath?: string; storagePath?: string; url: string }> {
  const ext = getExtFromMime(mimeType);
  const fileName = `${slot}-selection-image${ext}`;

  if (useGitHub) {
    const githubPath = await uploadConfigImageToGitHub(fileName, base64);
    return {
      githubPath,
      url: getGitHubContentProxyUrl(githubPath),
    };
  }

  const storage = getDocumentStorage();
  const buffer = Buffer.from(base64, "base64");
  const storagePath = await storage.saveDocument(
    buffer,
    fileName,
    mimeType,
    "config_admin"
  );
  return {
    storagePath,
    url: `/api/config/image?slot=${slot}&v=${Date.now()}`,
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
