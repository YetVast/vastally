"use client";

import { useEffect } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

interface SharedProfileAuthRedirectProps {
  signInHref: string;
  unitDisplayName: string;
  authError?: string;
}

/**
 * Client-side redirect to sign-in for shared-profile links. A client redirect (instead of a
 * 307) lets link-preview crawlers read this page's own metadata rather than the auth server's.
 */
export function SharedProfileAuthRedirect({
  signInHref,
  unitDisplayName,
  authError,
}: SharedProfileAuthRedirectProps) {
  useEffect(() => {
    if (!authError) {
      window.location.replace(signInHref);
    }
  }, [signInHref, authError]);

  return (
    <NoticeCard
      title={`Vivaha Maha Vedika — ${unitDisplayName}`}
      icon={<Sparkles size={24} aria-hidden="true" />}
      testId="shared-profile-auth-redirect"
      actions={
        <NoticeLink href={signInHref} fullPageLoad testId="shared-profile-signin-link">
          Sign in to View Profile
        </NoticeLink>
      }
    >
      <p>{authError || "Redirecting to sign in so you can view this profile securely..."}</p>
      {!authError && (
        <Loader2
          size={20}
          aria-hidden="true"
          style={{ color: "var(--primary)", animation: "spin 1s linear infinite" }}
        />
      )}
    </NoticeCard>
  );
}
