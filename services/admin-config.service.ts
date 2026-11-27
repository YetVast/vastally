import { getConfigStore } from "@/lib/db";
import { assertAdmin } from "@/lib/auth/rbac";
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
      displayName: cfg?.displayName ?? "VastAlliance",
    };
  }

  /**
   * Admin-only: update VastAlliance configuration images.
   * Rejects any attempt to modify the locked displayName field.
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

    // Upload bride image if provided
    if (input.brideSelectionImageBase64 && input.brideSelectionImageMimeType) {
      validateConfigImage(input.brideSelectionImageBase64, input.brideSelectionImageMimeType, "Bride selection image");
      const ext = getExtFromMime(input.brideSelectionImageMimeType);
      const fileName = `bride-selection${ext}`;
      const githubPath = await uploadConfigImageToGitHub(
        fileName,
        input.brideSelectionImageBase64,
        input.brideSelectionImageMimeType
      );
      updated = {
        ...updated,
        brideSelectionImagePath: githubPath,
        brideSelectionImageUrl: getGitHubContentProxyUrl(githubPath),
      };
    }

    // Upload groom image if provided
    if (input.groomSelectionImageBase64 && input.groomSelectionImageMimeType) {
      validateConfigImage(input.groomSelectionImageBase64, input.groomSelectionImageMimeType, "Groom selection image");
      const ext = getExtFromMime(input.groomSelectionImageMimeType);
      const fileName = `groom-selection${ext}`;
      const githubPath = await uploadConfigImageToGitHub(
        fileName,
        input.groomSelectionImageBase64,
        input.groomSelectionImageMimeType
      );
      updated = {
        ...updated,
        groomSelectionImagePath: githubPath,
        groomSelectionImageUrl: getGitHubContentProxyUrl(githubPath),
      };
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
