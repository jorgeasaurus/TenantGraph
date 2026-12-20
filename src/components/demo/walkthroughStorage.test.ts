import { beforeEach, describe, expect, it } from 'vitest';
import { walkthroughStepsForMode } from './sampleGuideSteps';
import {
  hasSeenWalkthrough,
  markWalkthroughSeen,
  resetMemoryWalkthroughStateForTests,
  walkthroughStorageKey,
} from './walkthroughStorage';

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe('walkthroughStorage', () => {
  beforeEach(() => {
    resetMemoryWalkthroughStateForTests();
  });

  it('tracks first-login walkthrough state per account key in storage', () => {
    const storage = createMemoryStorage();

    expect(hasSeenWalkthrough('user-a@contoso.com', storage)).toBe(false);
    expect(hasSeenWalkthrough('user-b@contoso.com', storage)).toBe(false);

    markWalkthroughSeen('User-A@Contoso.com ', storage);

    expect(hasSeenWalkthrough('user-a@contoso.com', storage)).toBe(true);
    expect(hasSeenWalkthrough('user-b@contoso.com', storage)).toBe(false);

    // Persists across fresh sessions when backed by localStorage
    resetMemoryWalkthroughStateForTests();
    expect(hasSeenWalkthrough('user-a@contoso.com', storage)).toBe(true);
    expect(storage.getItem(walkthroughStorageKey('user-a@contoso.com'))).toBe('1');
  });

  it('falls back safely to in-memory tracking when localStorage throws', () => {
    const throwingStorage = {
      getItem() {
        throw new Error('QuotaExceededError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };

    expect(hasSeenWalkthrough('sample', throwingStorage)).toBe(false);
    markWalkthroughSeen('sample', throwingStorage);
    expect(hasSeenWalkthrough('sample', throwingStorage)).toBe(true);
  });

  it('adapts walkthrough copy for live tenants vs sample tenants', () => {
    const liveSteps = walkthroughStepsForMode(false);
    const sampleSteps = walkthroughStepsForMode(true);

    expect(liveSteps).toHaveLength(sampleSteps.length);
    expect(liveSteps.find((s) => s.id === 'search')?.body).not.toContain('Macrodata');
    expect(liveSteps.find((s) => s.id === 'return')?.body).toContain('first sign-in');
    expect(sampleSteps.find((s) => s.id === 'search')?.body).toContain('Macrodata');
  });
});
