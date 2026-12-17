// Signal that a member's collections changed (created, edited, deleted, places added or removed), so
// lists elsewhere on screen, like "Your collections" behind the save sheet, refetch.

let version = 0;
const listeners = new Set<() => void>();

export function collectionsChanged(): void {
  version++;
  for (const l of listeners) l();
}

export function subscribeCollections(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function collectionsVersion(): number {
  return version;
}
