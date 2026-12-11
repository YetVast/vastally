import { IGitHubConnectionStore } from "./github-connection-types";
import { GitHubConnectionRecord } from "@/types/seeker";

export class InMemoryGitHubConnectionStore implements IGitHubConnectionStore {
  private connection: GitHubConnectionRecord | null = null;

  exportSnapshot(): GitHubConnectionRecord | null {
    return this.connection ? { ...this.connection } : null;
  }

  importSnapshot(conn: GitHubConnectionRecord | null): void {
    this.connection = conn ? { ...conn } : null;
  }

  async getConnection(): Promise<GitHubConnectionRecord | null> {
    return this.connection ? { ...this.connection } : null;
  }

  async saveConnection(connection: GitHubConnectionRecord): Promise<void> {
    this.connection = { ...connection };
  }

  async deleteConnection(): Promise<void> {
    this.connection = null;
  }
}
