import type { MouseEvent } from "react";

/** True when the browser itself opens the link, in a new tab or window. */
export const opensElsewhere = (event: MouseEvent) =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * For links that open a window on the page itself. A click that asks for a new tab or window
 * still follows the link.
 */
export const onPlainClick = (action: () => void) => (event: MouseEvent) => {
  if (opensElsewhere(event)) return;
  event.preventDefault();
  action();
};
