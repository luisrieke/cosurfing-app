// Signal that the member blocked or unblocked someone, so lists on screens below (feed, comments,
// place pages) refetch and the person's content disappears or comes back right away.

let version = 0;
const listeners = new Set<() => void>();

export function blocksChanged(): void {
  version++;
  for (const l of listeners) l();
}

export function subscribeBlocks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function blocksVersion(): number {
  return version;
}
