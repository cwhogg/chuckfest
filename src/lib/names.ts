/** A member's first name, or their full name when someone else in the group shares that first name. */
export function shortName(name: string, everyone: string[]): string {
  const first = (n: string) => n.trim().split(/\s+/)[0]
  return everyone.filter((n) => first(n) === first(name)).length > 1 ? name.trim() : first(name)
}
