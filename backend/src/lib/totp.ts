import { Role } from '@prisma/client';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { hashPassword, verifyPassword } from './password.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Avoids 0/O and 1/I confusion
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
export const MFA_CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const MFA_MAX_CHALLENGE_ATTEMPTS = 5;

export function roleRequiresMfa(role: Role): boolean {
  return role === Role.ADMIN || role === Role.OPS || role === Role.FINANCE;
}

export function shouldRequireMfaForUser(user: { role: Role; totpEnabled?: boolean }): boolean {
  if (user.totpEnabled) return true;
  return env.MFA_ENFORCE_PRIVILEGED_ROLES && roleRequiresMfa(user.role);
}

function getEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`vb-totp-secret-v1:${env.JWT_SECRET}`).digest();
}

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function formatManualTotpKey(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

export function encryptTotpSecret(plainSecret: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported TOTP secret format.');
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const encrypted = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function generateTotpCode(secret: string, timeMs = Date.now(), offsetSteps = 0): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS) + offsetSteps;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export function verifyTotpCode(secret: string, rawCode: string, timeMs = Date.now()): boolean {
  const digits = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits)) return false;
  const candidateBuf = Buffer.from(digits);
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secret, timeMs, offset);
    if (crypto.timingSafeEqual(candidateBuf, Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secret: string): string {
  const issuer = 'Victoria Butchery';
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}

export async function generateQrDataUrl(otpAuthUri: string): Promise<string> {
  return QRCode.toDataURL(otpAuthUri, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

export async function generateRecoveryCodes(count = 8): Promise<{
  plainCodes: string[];
  hashedCodes: string[];
}> {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    hashedCodes.push(await hashPassword(raw));
  }
  return { plainCodes, hashedCodes };
}

export async function consumeRecoveryCode(
  rawInput: string,
  storedHashes: string[]
): Promise<{ matched: boolean; remainingHashes: string[] }> {
  const normalized = rawInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 8 || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes };
  }
  for (let i = 0; i < storedHashes.length; i += 1) {
    const ok = await verifyPassword(normalized, storedHashes[i]);
    if (ok) {
      const remainingHashes = [...storedHashes.slice(0, i), ...storedHashes.slice(i + 1)];
      return { matched: true, remainingHashes };
    }
  }
  return { matched: false, remainingHashes: storedHashes };
}

