import { z } from 'zod';

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

// Base58 alphabet excluding 0, O, I, l
export const SOLANA_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Solana transaction signatures are 64-byte Ed25519 signatures encoded in Base58
export const SOLANA_SIGNATURE_REGEX = /^[1-9A-HJ-NP-Za-km-z]{64,92}$/;

// Strict RFC-style UUID check
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Cashtags must start with $ followed by 2-10 alphanumeric characters starting with a letter
export const CASHTAG_REGEX = /\$([A-Za-z][A-Za-z0-9]{1,9})\b/g;

export function normalizeUsername(input: string): string {
  return input.trim().replace(/^@/, '').toLowerCase();
}

export function isValidUsername(input: string): boolean {
  return USERNAME_REGEX.test(normalizeUsername(input));
}

export function isValidSolanaAddress(input: string): boolean {
  return SOLANA_MINT_REGEX.test(input.trim());
}

export function isValidSolanaSignature(input: string): boolean {
  return SOLANA_SIGNATURE_REGEX.test(input.trim());
}

export function isValidUuid(input: string): boolean {
  return UUID_REGEX.test(input.trim());
}

/**
 * Strips PostgREST `.or()` filter syntax and LIKE wildcards from user search queries.
 */
export function escapePostgrestLike(input: string): string {
  return input.replace(/[,()%_*\\'"`]/g, '').trim().slice(0, 40);
}

export const uuidSchema = z
  .string()
  .trim()
  .regex(UUID_REGEX, 'Invalid UUID format');

export const solanaAddressSchema = z
  .string()
  .trim()
  .regex(SOLANA_MINT_REGEX, 'Invalid Solana Base58 address');

export const solanaSignatureSchema = z
  .string()
  .trim()
  .regex(SOLANA_SIGNATURE_REGEX, 'Invalid Solana transaction signature');

export const usernameSchema = z
  .string()
  .trim()
  .transform(normalizeUsername)
  .refine(
    (v) => USERNAME_REGEX.test(v),
    'Username must be 3–20 lowercase letters, numbers, or underscores'
  );

export const chatMessageContentSchema = z
  .string()
  .trim()
  .min(1, 'Message cannot be empty')
  .max(1000, 'Message cannot exceed 1,000 characters');

export const positiveFiniteAmountSchema = z
  .number()
  .finite('Amount must be a finite number')
  .positive('Amount must be greater than zero')
  .max(1_000_000_000, 'Amount exceeds maximum limit');

export const AVATAR_COLORS = [
  '#1F8A5B',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#D97706',
  '#0D9488',
  '#4F46E5',
  '#DC2626',
] as const;

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
