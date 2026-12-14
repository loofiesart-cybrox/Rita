import type { MessageRecord } from '@/types';

const STRIPPED_METADATA_KEYS = new Set([
  'transaction_signature',
  'signature',
  'explorerUrl',
  'explorer_url',
  'sender_address',
  'recipient_address',
  'destinationAddress',
  'destination_address',
  'public_address',
  'publicAddress',
  'taker',
]);

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeExplorerUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'solscan.io' && parsed.hostname !== 'explorer.solana.com') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeTokenLabel(raw: unknown, maxLen = 40): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

function scrubWalletFields(obj: unknown): unknown {
  if (Array.isArray(obj)) {
    return obj.map(scrubWalletFields);
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (STRIPPED_METADATA_KEYS.has(k)) continue;
      out[k] = scrubWalletFields(v);
    }
    return out;
  }
  return obj;
}

/**
 * Strips transaction signatures, Solscan URLs, and raw user wallet addresses
 * from chat messages while preserving Solana token mint / contract addresses.
 */
export function sanitizeChatMessage<T extends Partial<MessageRecord>>(msg: T): T {
  const cleanMeta =
    msg.metadata && typeof msg.metadata === 'object'
      ? (scrubWalletFields(msg.metadata) as MessageRecord['metadata'])
      : msg.metadata;

  let cleanSender = msg.sender;
  if (cleanSender && typeof cleanSender === 'object') {
    const { ...rest } = cleanSender as unknown as Record<string, unknown>;
    delete rest.public_address;
    if ('avatar_url' in rest) {
      rest.avatar_url = sanitizeImageUrl(rest.avatar_url);
    }
    cleanSender = rest as unknown as MessageRecord['sender'];
  }

  return {
    ...msg,
    metadata: cleanMeta,
    sender: cleanSender,
  };
}
