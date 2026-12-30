"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Bookmark, EyeOff, Heart, PhoneCall } from "lucide-react";
import { opensElsewhere } from "@/lib/ui/plain-click";
import styles from "./Navbar.module.css";

const LINKS = [
  { tab: "open", name: "Matches", Icon: Heart },
  { tab: "contacted", name: "Contacted", Icon: PhoneCall },
  { tab: "saved", name: "Saved", Icon: Bookmark },
  { tab: "hidden", name: "Hidden Profiles", Icon: EyeOff },
];

/** The sections of the Matches page. The sections without a link here count as "Matches". */
export function MatchesNavLinks({ pathname, href }: { pathname: string; href: string }) {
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

  const open = (event: MouseEvent, tab: string) => {
    if (opensElsewhere(event)) return;
    setNamed({ tab, address }); // Marked at once, before the page arrives.
    // The Matches page, if it is on the screen, opens its sections itself. Otherwise the link does.
    const request = new CustomEvent("vmv:matches-tab-request", {
      cancelable: true,
      detail: { tab },
    });
    if (!window.dispatchEvent(request)) event.preventDefault();
  };

  return LINKS.map(({ tab, name, Icon }) => {
    const [firstWord, ...otherWords] = name.split(" ");
    return (
      <Link
        key={tab}
        href={`${href}?tab=${tab}`}
        aria-label={name}
        aria-current={active === tab ? "page" : undefined}
        title={name}
        className={`${styles.navLink} ${active === tab ? styles.activeNavLink : ""}`}
        onClick={(event) => open(event, tab)}
      >
        <Icon size={18} aria-hidden="true" />
        <span className={styles.navTextLabel}>
          {firstWord}
          {otherWords.length > 0 && (
            <span className={styles.navSecondWord}> {otherWords.join(" ")}</span>
          )}
        </span>
      </Link>
    );
  });
}
