"use client";

import { useEffect } from "react";
import { Loader2, Sparkles } from "lucide-react";

interface SharedProfileAuthRedirectProps {
  signInHref: string;
  unitDisplayName: string;
  authError?: string;
}

/**
 * Lightweight client redirect rendered on unauthenticated shared-profile requests.
 * Allows social link-preview crawlers (WhatsApp, Telegram, SMS) to read Vivaha Maha Vedika
 * Open Graph metadata from this route instead of following a 307 redirect to Yet Vast Auth,
 * while immediately redirecting real unauthenticated browsers to the unit login flow
 * preserving the original shared profile URL as the return destination.
 */
export function SharedProfileAuthRedirect({
  signInHref,
  unitDisplayName,
  authError,
}: SharedProfileAuthRedirectProps) {
  useEffect(() => {
    if (authError) return;
    if (typeof window !== "undefined") {
      window.location.replace(signInHref);
    }
  }, [signInHref, authError]);

  return (
    <div
      style={{
        maxWidth: "520px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-xl)",
        padding: "2.5rem 2rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.85rem",
      }}
      data-testid="shared-profile-auth-redirect"
    >
      <div
        style={{
          width: "52px",
          height: "52px",
          borderRadius: "50%",
          backgroundColor: "var(--secondary)",
          color: "var(--primary)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Sparkles size={24} aria-hidden="true" />
      </div>
      <h1 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 700, color: "var(--foreground)" }}>
        Vivaha Maha Vedika — {unitDisplayName}
      </h1>
      <p style={{ margin: 0, fontSize: "0.92rem", color: "var(--muted-foreground)", lineHeight: 1.55 }}>
        {authError
          ? authError
          : "Redirecting to sign in so you can view this profile securely..."}
      </p>
      {!authError && (
        <Loader2
          size={20}
          aria-hidden="true"
          style={{ color: "var(--primary)", animation: "spin 1s linear infinite" }}
        />
      )}
      <a
        href={signInHref}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "0.68rem 1.35rem",
          borderRadius: "var(--radius-md)",
          backgroundColor: "var(--primary)",
          color: "var(--primary-foreground)",
          fontSize: "0.9rem",
          fontWeight: 600,
          textDecoration: "none",
          marginTop: "0.35rem",
        }}
        data-testid="shared-profile-signin-link"
      >
        Sign in to View Profile
      </a>
    </div>
  );
}
