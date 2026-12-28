import type { MouseEvent } from "react";

/**
 * For links that open a window on the page itself. A click that asks for a new tab or window
 * still follows the link.
 */
export const onPlainClick = (action: () => void) => (event: MouseEvent) => {
  const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (opensElsewhere || event.button !== 0) return;
  event.preventDefault();
  action();
};
