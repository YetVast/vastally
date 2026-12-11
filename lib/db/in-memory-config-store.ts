import { IConfigStore } from "./config-types";
import { VastAllianceConfig } from "@/types/seeker";

export class InMemoryConfigStore implements IConfigStore {
  private config: VastAllianceConfig | null = null;

  exportSnapshot(): VastAllianceConfig | null {
    return this.config ? JSON.parse(JSON.stringify(this.config)) : null;
  }

  importSnapshot(config: VastAllianceConfig | null): void {
    this.config = config ? JSON.parse(JSON.stringify(config)) : null;
  }

  async getConfig(): Promise<VastAllianceConfig | null> {
    return this.config ? JSON.parse(JSON.stringify(this.config)) : null;
  }

  async saveConfig(config: VastAllianceConfig): Promise<void> {
    this.config = JSON.parse(JSON.stringify(config));
  }
}
