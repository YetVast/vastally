import { handleSeekerProfilesGet } from "@/lib/api/seeker-experience-handlers";

export async function GET() {
  return handleSeekerProfilesGet(null);
}
