/** Two letters that stand for a name, such as "AR" for "Asha Rao". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return initials.toUpperCase();
}
