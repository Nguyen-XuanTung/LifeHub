import { describe, expect, it } from 'vitest';
import {
  computeAccessKeyFingerprint,
  generateAccessKey,
  hashAccessKey,
  isAccessKeyConfigured,
  parseAccessKeyHash,
  timingSafeEqualHex,
  verifyAccessKey,
} from '../../src/worker/infrastructure/accessKey';

describe('Personal Access Key cryptography', () => {
  it('generates high-entropy 192-bit access keys with unique values', () => {
    const k1 = generateAccessKey();
    const k2 = generateAccessKey();
    expect(k1).toMatch(/^lh_[A-Za-z0-9_-]{32}$/);
    expect(k2).toMatch(/^lh_[A-Za-z0-9_-]{32}$/);
    expect(k1).not.toBe(k2);
  });

  it('rejects short PINs or weak keys and salts hashes uniquely', async () => {
    await expect(hashAccessKey('123456')).rejects.toThrow();
    await expect(hashAccessKey('short-key')).rejects.toThrow();

    const key = generateAccessKey();
    const h1 = await hashAccessKey(key);
    const h2 = await hashAccessKey(key);
    expect(h1).not.toBe(h2);
    expect(parseAccessKeyHash(h1)).not.toBeNull();
    expect(isAccessKeyConfigured({ ACCESS_KEY_HASH: h1 })).toBe(true);
    expect(isAccessKeyConfigured({ ACCESS_KEY_HASH: '' })).toBe(false);
    expect(isAccessKeyConfigured({ ACCESS_KEY_HASH: 'plaintext-secret' })).toBe(false);
  });

  it('verifies correct access key with constant-time comparison and rejects invalid keys', async () => {
    const key = generateAccessKey();
    const stored = await hashAccessKey(key);

    expect(await verifyAccessKey(key, { ACCESS_KEY_HASH: stored })).toBe(true);
    expect(await verifyAccessKey(`  ${key}\n`, { ACCESS_KEY_HASH: stored })).toBe(true);
    expect(await verifyAccessKey(`${key}x`, { ACCESS_KEY_HASH: stored })).toBe(false);
    expect(await verifyAccessKey('123456', { ACCESS_KEY_HASH: stored })).toBe(false);
    expect(await verifyAccessKey(key, { ACCESS_KEY_HASH: undefined })).toBe(false);

    expect(timingSafeEqualHex('aabbcc', 'AABBCC')).toBe(true);
    expect(timingSafeEqualHex('aabbcc', 'aabbcd')).toBe(false);
    expect(timingSafeEqualHex('aabb', 'aabbcc')).toBe(false);
    expect(timingSafeEqualHex('', '')).toBe(false);
  });

  it('changes fingerprint on key rotation and returns null when unconfigured', async () => {
    const h1 = await hashAccessKey(generateAccessKey());
    const h2 = await hashAccessKey(generateAccessKey());

    const fp1 = await computeAccessKeyFingerprint({ ACCESS_KEY_HASH: h1 });
    const fp2 = await computeAccessKeyFingerprint({ ACCESS_KEY_HASH: h2 });
    const fpNone = await computeAccessKeyFingerprint({ ACCESS_KEY_HASH: undefined });

    expect(fp1).toMatch(/^[0-9a-f]{24}$/);
    expect(fp2).toMatch(/^[0-9a-f]{24}$/);
    expect(fp1).not.toBe(fp2);
    expect(fpNone).toBeNull();
  });
});
