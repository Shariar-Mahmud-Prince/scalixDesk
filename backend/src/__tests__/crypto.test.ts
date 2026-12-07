import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../utils/crypto';

describe('AES-256-GCM secret encryption', () => {
  const hexKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('encrypts and decrypts secrets round-trip with unique random IVs', () => {
    const plain = 'smtp-app-password-super-secret-!@#';
    const enc1 = encryptSecret(plain, hexKey);
    const enc2 = encryptSecret(plain, hexKey);

    expect(enc1).not.toBe(plain);
    expect(enc1).not.toBe(enc2);
    expect(enc1.split(':')).toHaveLength(3);
    expect(decryptSecret(enc1, hexKey)).toBe(plain);
    expect(decryptSecret(enc2, hexKey)).toBe(plain);
  });

  it('throws when decrypting with the wrong key or tampered ciphertext', () => {
    const encrypted = encryptSecret('secret-token', hexKey);
    const otherKey = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

    expect(() => decryptSecret(encrypted, otherKey)).toThrow();
    expect(() => decryptSecret('malformed-value', hexKey)).toThrow();
  });
});
