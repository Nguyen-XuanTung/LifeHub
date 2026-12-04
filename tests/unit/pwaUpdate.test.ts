import { describe, expect, it } from 'vitest';
import {
  AUTO_RELOAD_GUARD_KEY,
  canTriggerAutoReload,
  isSafeToAutoApplyUpdate,
  markAutoReloadAttempt,
} from '../../src/client/lib/pwa';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('PWA update safety and anti-reload-loop guards', () => {
  it('allows auto-apply only when online with no unsynced outbox, no open dialog, and no focused input', () => {
    expect(
      isSafeToAutoApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 0,
        hasOpenDialog: false,
        hasActiveFormInput: false,
      }),
    ).toBe(true);

    expect(
      isSafeToAutoApplyUpdate({
        isOnline: false,
        pendingOutboxCount: 0,
        hasOpenDialog: false,
        hasActiveFormInput: false,
      }),
    ).toBe(false);

    expect(
      isSafeToAutoApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 2,
        hasOpenDialog: false,
        hasActiveFormInput: false,
      }),
    ).toBe(false);

    expect(
      isSafeToAutoApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 0,
        hasOpenDialog: true,
        hasActiveFormInput: false,
      }),
    ).toBe(false);

    expect(
      isSafeToAutoApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 0,
        hasOpenDialog: false,
        hasActiveFormInput: true,
      }),
    ).toBe(false);
  });

  it('prevents infinite reload loops for the same target version and enforces cooldown', () => {
    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;

    expect(canTriggerAutoReload('v2.0.0', storage, t0)).toBe(true);
    markAutoReloadAttempt('v2.0.0', storage, t0);

    // Same version must never reload again even after cooldown
    expect(canTriggerAutoReload('v2.0.0', storage, t0 + 60_000)).toBe(false);

    // Even a different version is blocked within 15s cooldown
    expect(canTriggerAutoReload('v3.0.0', storage, t0 + 5_000)).toBe(false);

    // Different version after cooldown is allowed
    expect(canTriggerAutoReload('v3.0.0', storage, t0 + 20_000)).toBe(true);

    // Corrupt JSON in storage degrades safely without throwing
    storage.setItem(AUTO_RELOAD_GUARD_KEY, '{bad-json');
    expect(canTriggerAutoReload('v4.0.0', storage, t0 + 30_000)).toBe(true);
  });
});
