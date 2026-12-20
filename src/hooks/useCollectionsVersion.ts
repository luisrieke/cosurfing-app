import { useSyncExternalStore } from 'react';

import { collectionsVersion, subscribeCollections } from '@/lib/collectionsChanged';

/** Changes whenever the member's collections change; put it in a query key to refetch. */
export function useCollectionsVersion(): number {
  return useSyncExternalStore(subscribeCollections, collectionsVersion, collectionsVersion);
}
