import { handleGitHubRepoCreatePost } from "@/lib/api/unit-handlers";

export async function POST() {
  return handleGitHubRepoCreatePost(null);
}
