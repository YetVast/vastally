import { PAGE_CHANGE_EVENT } from "@/lib/ui/page-change";

/** Next.js calls this as soon as somebody goes to another page, long before that page arrives. */
export function onRouterTransitionStart(url: string) {
  // Next.js is inside a React transition here. An update made now would wait for the new page too.
  queueMicrotask(() =>
    window.dispatchEvent(new CustomEvent(PAGE_CHANGE_EVENT, { detail: { url } }))
  );
}
