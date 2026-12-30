"use client";

import { useEffect } from "react";
import { LockKeyhole } from "lucide-react";
import { ErrorBanner, NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { Spinner } from "@/components/ui/Spinner";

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
      title={authError ? "Signing In Did Not Work" : "One Moment, Please"}
      icon={<LockKeyhole aria-hidden="true" />}
      testId="shared-profile-auth-redirect"
      actions={
        <NoticeLink href={signInHref} fullPageLoad testId="shared-profile-signin-link">
          Sign in with Google
        </NoticeLink>
      }
    >
      <ErrorBanner message={authError} />
      <p>
        This profile from <strong>{unitDisplayName}</strong> on Vivaha Maha Vedika can only be seen
        after signing in.
      </p>
      {!authError && <Spinner size={20} color="var(--primary)" />}
    </NoticeCard>
  );
}
