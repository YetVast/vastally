import { GitHubConnectionRecord } from "@/types/seeker";

export interface IGitHubConnectionStore {
  getConnection(): Promise<GitHubConnectionRecord | null>;
  saveConnection(connection: GitHubConnectionRecord): Promise<void>;
  deleteConnection(): Promise<void>;
}
