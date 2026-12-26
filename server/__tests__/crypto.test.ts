import { describe, expect, it } from 'vitest';
import { decryptApiKey, encryptApiKey, getKeyHint } from '../crypto.ts';

describe('crypto (AES-256-GCM)', () => {
  it('encrypts and decrypts an API key round-trip', () => {
    const secret = 'sk-proj-test-98f3a1c0b2e79a1f';
    const enc = encryptApiKey(secret);

    expect(enc).not.toContain(secret);
    expect(enc.split(':')).toHaveLength(3);
    expect(decryptApiKey(enc)).toBe(secret);
  });

  it('produces unique ciphertexts for identical plaintext (random IV)', () => {
    const secret = 'sk-same-key-value-1234';
    const a = encryptApiKey(secret);
    const b = encryptApiKey(secret);

    expect(a).not.toBe(b);
    expect(decryptApiKey(a)).toBe(secret);
    expect(decryptApiKey(b)).toBe(secret);
  });

  it('returns null on tampered ciphertext or invalid format', () => {
    const enc = encryptApiKey('sk-tamper-check-5678');
    const [iv, tag, cipher] = enc.split(':');
    const flipped = `${iv}:${tag}:${cipher.slice(0, -1)}${cipher.endsWith('0') ? '1' : '0'}`;

    expect(decryptApiKey(flipped)).toBeNull();
    expect(decryptApiKey('not-a-valid-payload')).toBeNull();
    expect(decryptApiKey(null)).toBeNull();
  });

  it('extracts masked 4-character key hint', () => {
    expect(getKeyHint('sk-100ms-live-9a1f')).toBe('9a1f');
    expect(getKeyHint('  abcd  ')).toBe('abcd');
    expect(getKeyHint('xy')).toBe('xy');
  });
});
