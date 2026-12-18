import { IConfigStore } from "./config-types";
import { UnitConfig } from "@/types/seeker";

export class InMemoryConfigStore implements IConfigStore {
  private config: UnitConfig | null = null;

  exportSnapshot(): UnitConfig | null {
    return this.config ? JSON.parse(JSON.stringify(this.config)) : null;
  }

  importSnapshot(config: UnitConfig | null): void {
    this.config = config ? JSON.parse(JSON.stringify(config)) : null;
  }

  async getConfig(): Promise<UnitConfig | null> {
    return this.config ? JSON.parse(JSON.stringify(this.config)) : null;
  }

  async saveConfig(config: UnitConfig): Promise<void> {
    this.config = JSON.parse(JSON.stringify(config));
  }
}
