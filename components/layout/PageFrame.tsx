"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { prefersReducedMotion } from "@/lib/ui/motion";
import { PAGE_CHANGE_EVENT } from "@/lib/ui/page-change";

/** Holds the page. A new page glides in, and a thin bar at the top runs while it is on its way. */
export function PageFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const address = `${pathname}?${useSearchParams()}`;
  const { beginNavigationLoading, endNavigationLoading } = useLoadingOverlay();
  const mainRef = useRef<HTMLElement>(null);
  const shownPathname = useRef(pathname);
  const isOnItsWay = useRef(false);

  useEffect(() => {
    const onPageChange = (event: Event) => {
      const { url } = (event as CustomEvent<{ url: string }>).detail;
      const { pathname: nextPath, search } = new URL(url, window.location.href);
      if (nextPath === window.location.pathname && search === window.location.search) return;
      isOnItsWay.current = true;
      beginNavigationLoading("Loading...");
    };
    window.addEventListener(PAGE_CHANGE_EVENT, onPageChange);
    return () => window.removeEventListener(PAGE_CHANGE_EVENT, onPageChange);
  }, [beginNavigationLoading]);

  useEffect(() => {
    if (!isOnItsWay.current) return;
    isOnItsWay.current = false;
    endNavigationLoading();
  }, [address, endNavigationLoading]);

  // Not a CSS animation: that would need a new element for every page, and lose what is in it.
  useLayoutEffect(() => {
    if (shownPathname.current === pathname) return;
    shownPathname.current = pathname;
    if (prefersReducedMotion()) return;
    mainRef.current?.animate(
      [
        { opacity: 0, translate: "0 14px" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 380, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }, [pathname]);

  return (
    <main ref={mainRef} id="content" className="vmvMainContent">
      {children}
    </main>
  );
}
