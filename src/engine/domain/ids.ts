// Higher numbers than this come only from hand-written files; ignore them so
// that adding one stays exact.
const LARGEST = 1e12;

/** Next readable id such as s4, one above the highest number among those given. */
export function nextId(prefix: string, items: readonly { id: string }[]): string {
  const used = new Set<string>();
  let highest = 0;
  for (const { id } of items) {
    used.add(id);
    const n = id.startsWith(prefix) ? Number(id.slice(prefix.length)) : NaN;
    if (Number.isInteger(n) && n > highest && n <= LARGEST) highest = n;
  }
  let next = highest + 1;
  while (used.has(`${prefix}${next}`)) next++;
  return `${prefix}${next}`;
}
