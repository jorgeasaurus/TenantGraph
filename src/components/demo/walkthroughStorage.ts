const WALKTHROUGH_STORAGE_PREFIX = 'tenantGraph.walkthrough.seen.v1:';

const memorySeenKeys = new Set<string>();

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) {
    return explicit;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function walkthroughStorageKey(accountKey: string): string {
  const normalized = accountKey.trim().toLowerCase() || 'default';
  return `${WALKTHROUGH_STORAGE_PREFIX}${normalized}`;
}

export function hasSeenWalkthrough(accountKey: string, storage?: StorageLike | null): boolean {
  const key = walkthroughStorageKey(accountKey);
  if (memorySeenKeys.has(key)) {
    return true;
  }

  const target = resolveStorage(storage);
  if (!target) {
    return false;
  }

  try {
    return target.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function markWalkthroughSeen(accountKey: string, storage?: StorageLike | null): void {
  const key = walkthroughStorageKey(accountKey);
  memorySeenKeys.add(key);

  const target = resolveStorage(storage);
  if (!target) {
    return;
  }

  try {
    target.setItem(key, '1');
  } catch {
    // Restricted storage (e.g. private browsing) falls back to in-memory tracking for the session.
  }
}

export function resetMemoryWalkthroughStateForTests(): void {
  memorySeenKeys.clear();
}
