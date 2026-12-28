"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Bookmark, EyeOff, Heart, PhoneCall } from "lucide-react";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import styles from "./Navbar.module.css";

const LINKS = [
  { tab: "open", name: "Matches", page: "Matches", Icon: Heart },
  { tab: "contacted", name: "Contacted", page: "Contacted Profiles", Icon: PhoneCall },
  { tab: "saved", name: "Saved", page: "Saved Profiles", Icon: Bookmark },
  { tab: "hidden", name: "Hidden Profiles", page: "Hidden Profiles", Icon: EyeOff },
];

/** The sections of the Matches page. The sections without a link here count as "Matches". */
export function MatchesNavLinks({ pathname, href }: { pathname: string; href: string }) {
  const { beginNavigationLoading } = useLoadingOverlay();
  const searchParams = useSearchParams();
  const address = `${pathname}?${searchParams}`;
  /** The section last named by a click or by the page itself; a new address replaces it. */
  const [named, setNamed] = useState<{ tab: string; address: string } | null>(null);

  useEffect(() => {
    const onTabChange = (event: Event) => {
      const { tab } = (event as CustomEvent<{ tab: string }>).detail;
      setNamed({ tab, address });
    };
    window.addEventListener("vmv:matches-tab-change", onTabChange);
    return () => window.removeEventListener("vmv:matches-tab-change", onTabChange);
  }, [address]);

  let current: string | null = null;
  if (named?.address === address) {
    current = named.tab;
  } else if (pathname.startsWith(href)) {
    const section = pathname.slice(href.length + 1);
    current = (searchParams.get("tab") || section || "open").trim().toLowerCase();
  }
  const active = current && (LINKS.find(({ tab }) => tab === current)?.tab ?? "open");

  const open = (tab: string, page: string) => {
    if (current === tab) return;
    setNamed({ tab, address });
    // Shown at once, before the request for the page starts.
    beginNavigationLoading(`Loading ${page}...`);
    window.dispatchEvent(
      new CustomEvent("vmv:matches-tab-starting", { detail: { tab, label: page } })
    );
  };

  return LINKS.map(({ tab, name, page, Icon }, index) => {
    const [firstWord, ...otherWords] = name.split(" ");
    return (
      <Fragment key={tab}>
        {index > 0 && <span className={styles.seekerNavDivider} aria-hidden="true" />}
        <Link
          href={`${href}?tab=${tab}`}
          aria-label={name}
          aria-current={active === tab ? "page" : undefined}
          title={name}
          className={`${styles.navLink} ${active === tab ? styles.activeNavLink : ""}`}
          onClick={() => open(tab, page)}
        >
          <Icon size={16} aria-hidden="true" />
          <span className={styles.navTextLabel}>
            {firstWord}
            {otherWords.length > 0 && (
              <span className={styles.navSecondWord}> {otherWords.join(" ")}</span>
            )}
          </span>
        </Link>
      </Fragment>
    );
  });
}
