import { IConfigStore } from "./config-types";
import { VastAllianceConfig } from "@/types/seeker";

export class InMemoryConfigStore implements IConfigStore {
  private config: VastAllianceConfig | null = null;

  async getConfig(): Promise<VastAllianceConfig | null> {
    return this.config;
  }

  async saveConfig(config: VastAllianceConfig): Promise<void> {
    this.config = { ...config };
  }
}
