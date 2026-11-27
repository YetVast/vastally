import { VastAllianceConfig } from "@/types/seeker";

export interface IConfigStore {
  getConfig(): Promise<VastAllianceConfig | null>;
  saveConfig(config: VastAllianceConfig): Promise<void>;
}
