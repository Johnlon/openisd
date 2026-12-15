/** Keep chart labels distinct while preserving their original order and text. */
export function disambiguateNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  const counts = new Map<string, number>();
  return names.map(name => {
    let count = counts.get(name) ?? 1;
    let label = count === 1 ? name : `${name} (${count})`;
    while (used.has(label)) {
      count++;
      label = `${name} (${count})`;
    }
    counts.set(name, count + 1);
    used.add(label);
    return label;
  });
}
