import { UnitConfig } from "@/types/seeker";

export interface IConfigStore {
  getConfig(): Promise<UnitConfig | null>;
  saveConfig(config: UnitConfig): Promise<void>;
}
