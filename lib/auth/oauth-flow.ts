import { nowInSeconds, signToken, verifyToken } from "@/lib/auth/signed-token";

const FLOW_PURPOSE = "vmv-oauth-flow-v1.";
export const OAUTH_FLOW_TTL_SECONDS = 10 * 60;

/** What the callback must know about the sign-in attempt this browser started. */
export interface OAuthFlow {
  state: string;
  codeVerifier: string;
  applicationId: string;
  redirectUri: string;
  appOrigin: string;
  returnTo?: string;
}

export function signOAuthFlow(flow: OAuthFlow): string {
  return signToken({ ...flow, exp: nowInSeconds() + OAUTH_FLOW_TTL_SECONDS }, FLOW_PURPOSE);
}

export function verifyOAuthFlow(cookie: string | undefined): OAuthFlow | null {
  const flow = verifyToken<OAuthFlow & { exp: number }>(cookie, FLOW_PURPOSE);
  return flow?.state && flow.codeVerifier ? (flow as OAuthFlow) : null;
}
