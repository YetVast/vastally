"use client";

import { CloudAlert } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

interface ErrorPageProps {
  /** Next.js leaves the message of a server error out and gives it a number instead. */
  error: Error & { digest?: string };
}

/** Shown in place of a page that failed. The page header stays usable. */
export default function ErrorPage({ error }: ErrorPageProps) {
  return (
    <NoticeCard
      title="Something Went Wrong"
      tone="danger"
      role="alert"
      icon={<CloudAlert aria-hidden="true" />}
      testId="page-error"
      actions={
        <>
          {/* An empty address is the page itself. */}
          <NoticeLink href="" fullPageLoad>
            Try Again
          </NoticeLink>
          <NoticeLink href="/" variant="secondary">
            Go to the Start Page
          </NoticeLink>
        </>
      }
    >
      <p>This page could not be shown. Please try again in a moment.</p>
      {error.digest && <p>If it keeps happening, tell your administrator this number: {error.digest}</p>}
    </NoticeCard>
  );
}
