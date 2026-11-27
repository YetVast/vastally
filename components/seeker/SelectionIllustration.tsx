import React from "react";

interface SelectionIllustrationProps {
  variant: "bride" | "groom";
  className?: string;
}

/**
 * Fallback vector illustrations for Bride / Groom selection cards when
 * custom administrator-configured images are not set or fail to load.
 */
export function SelectionIllustration({ variant, className }: SelectionIllustrationProps) {
  if (variant === "bride") {
    return (
      <div
        className={className}
        aria-label="Bride illustration"
        style={{
          width: 140,
          height: 140,
          borderRadius: "var(--radius-lg)",
          background: "linear-gradient(135deg, rgba(75, 0, 132, 0.12), rgba(255, 255, 17, 0.18))",
          border: "1px solid var(--brand-border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg
          width="88"
          height="88"
          viewBox="0 0 96 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-hidden="true"
        >
          {/* Subtle floral crown / veil */}
          <path
            d="M24 44C24 27 34 16 48 16C62 16 72 27 72 44V74C65 78 57 80 48 80C39 80 31 78 24 74V44Z"
            fill="rgba(75, 0, 132, 0.14)"
            stroke="var(--primary)"
            strokeWidth="2.2"
          />
          <circle cx="48" cy="36" r="13" fill="var(--card)" stroke="var(--primary)" strokeWidth="2.5" />
          {/* Tiara / Bindi accent */}
          <path d="M39 24L44 19L48 23L52 19L57 24" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="48" cy="33" r="2" fill="var(--primary)" />
          {/* Bride attire shoulders */}
          <path
            d="M27 76C29 61 37 54 48 54C59 54 67 61 69 76"
            fill="var(--primary)"
            fillOpacity="0.16"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          {/* Necklace */}
          <path
            d="M40 55C43 60 53 60 56 55"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={className}
      aria-label="Groom illustration"
      style={{
        width: 140,
        height: 140,
        borderRadius: "var(--radius-lg)",
        background: "linear-gradient(135deg, rgba(75, 0, 132, 0.12), rgba(101, 92, 107, 0.12))",
        border: "1px solid var(--brand-border)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg
        width="88"
        height="88"
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-hidden="true"
      >
        <circle cx="48" cy="34" r="14" fill="var(--card)" stroke="var(--primary)" strokeWidth="2.5" />
        {/* Hair / Turban line */}
        <path
          d="M34 31C36 22 42 18 48 18C54 18 60 22 62 31"
          stroke="var(--primary)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Suit / Sherwani shoulders */}
        <path
          d="M24 78C26 61 36 53 48 53C60 53 70 61 72 78"
          fill="var(--primary)"
          fillOpacity="0.16"
          stroke="var(--primary)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Lapels & Bowtie */}
        <path
          d="M40 54L48 68L56 54"
          stroke="var(--primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M42 56L48 59L54 56L54 61L48 59L42 61Z"
          fill="var(--primary)"
        />
      </svg>
    </div>
  );
}
