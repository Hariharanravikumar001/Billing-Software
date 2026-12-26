import { describe, expect, it } from 'vitest';
import { hashSecret, verifySecret, sha256Hex, generateOpaqueToken } from '../lib/crypto';
import { redactSensitive } from '../lib/logger';

describe('crypto & secret hygiene', () => {
  it('hashes and verifies passwords/PINs with per-value random salts', () => {
    const h1 = hashSecret('482910');
    const h2 = hashSecret('482910');
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain('482910');
    expect(verifySecret('482910', h1)).toBe(true);
    expect(verifySecret('482911', h1)).toBe(false);
    expect(verifySecret('482910', 'invalid')).toBe(false);
  });

  it('generates opaque tokens and deterministic SHA-256 digests', () => {
    const tok = generateOpaqueToken(32);
    expect(tok.length).toBeGreaterThanOrEqual(40);
    expect(sha256Hex(tok)).toHaveLength(64);
  });

  it('redacts sensitive fields from logs', () => {
    const redacted = redactSensitive({
      email: 'owner@shop.in',
      password: 'secret',
      pin: '123456',
      nested: { deviceToken: 'abc', ok: true },
    }) as Record<string, unknown>;
    expect(redacted.email).toBe('owner@shop.in');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.pin).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).deviceToken).toBe('[REDACTED]');
  });
});
