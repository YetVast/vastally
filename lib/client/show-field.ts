/**
 * Puts the cursor in a field that needs correcting, in the middle of the screen: a bar that stays
 * at the bottom would otherwise cover fields the browser takes for visible.
 */
export function showField(id: string): void {
  const field = document.getElementById(id);
  field?.focus({ preventScroll: true });
  field?.scrollIntoView({ block: "center", behavior: "smooth" });
}
