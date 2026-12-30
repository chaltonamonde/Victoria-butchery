import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env.js';

const SALT_ROUNDS = env.NODE_ENV === 'test' ? 6 : 12;

const BLOCKED_COMMON_PASSWORDS = new Set([
  'password123!',
  'admin@1234',
  'welcome#2026',
  'qwerty1234!',
  '1234567890!',
]);

export function isBlockedDefaultSeedPassword(plainPassword: string): boolean {
  return plainPassword.trim().toLowerCase() === 'victoria#2026!';
}

/**
 * Shared strong-password validation for new accounts, self-service password changes,
 * and Admin password resets. Never applied to login so existing users are never locked out.
 */
export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long.')
  .max(128, 'Password must be at most 128 characters long.')
  .refine((val) => /[A-Z]/.test(val), 'Include at least one uppercase letter (A–Z).')
  .refine((val) => /[a-z]/.test(val), 'Include at least one lowercase letter (a–z).')
  .refine((val) => /[0-9]/.test(val), 'Include at least one number (0–9).')
  .refine(
    (val) => /[^A-Za-z0-9]/.test(val),
    'Include at least one symbol (for example ! @ # $ %).'
  )
  .refine(
    (val) => !BLOCKED_COMMON_PASSWORDS.has(val.trim().toLowerCase()),
    'Choose a unique personal password instead of a common or default password.'
  );

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

