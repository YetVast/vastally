import type { UnitConfig } from "@/types/seeker";
import { Collection, type DocumentDatabase } from "./document-db";

const CONFIG_ID = "vastalliance_config";

/** Settings of one bureau: contact phone and the bride/groom selection images. */
export class ConfigStore {
  private readonly configs: Collection<UnitConfig>;

  constructor(db: DocumentDatabase, prefix = "") {
    this.configs = new Collection<UnitConfig>(db, `${prefix}app_config`);
  }

  getConfig(): Promise<UnitConfig | null> {
    return this.configs.get(CONFIG_ID);
  }

  saveConfig(config: UnitConfig): Promise<void> {
    return this.configs.save(CONFIG_ID, config);
  }
}
