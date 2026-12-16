import {
  handleGitHubConnectionDelete,
  handleGitHubConnectionGet,
} from "@/lib/api/unit-handlers";

export async function GET() {
  return handleGitHubConnectionGet(null);
}

export async function DELETE() {
  return handleGitHubConnectionDelete(null);
}
