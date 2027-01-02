import { useSyncExternalStore } from 'react';

import { blocksVersion, subscribeBlocks } from '@/lib/blocksChanged';

/** Changes whenever the member blocks or unblocks someone; put it in a query key to refetch. */
export function useBlocksVersion(): number {
  return useSyncExternalStore(subscribeBlocks, blocksVersion, blocksVersion);
}
