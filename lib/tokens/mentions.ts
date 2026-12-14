import { CASHTAG_REGEX, SOLANA_MINT_REGEX } from '@/lib/validation';

export type MessageSegment =
  | { type: 'text'; value: string }
  | { type: 'cashtag'; symbol: string; raw: string }
  | { type: 'mint'; address: string }
  | { type: 'mention'; username: string; isRita: boolean };

/**
 * Splits a message into plain text, explicit $TICKER cashtags,
 * valid base58 Solana mint addresses (32-44 chars), and @mentions.
 * Never auto-links bare English words without a $ prefix.
 */
export function parseMessageSegments(text: string): MessageSegment[] {
  if (!text) return [];

  // Combined pattern:
  // 1) @username (including @Rita)
  // 2) $TICKER cashtag
  // 3) 32-44 char base58 Solana address bounded by non-base58 chars
  const tokenPattern =
    /(@[A-Za-z0-9_]{3,20})|(\$[A-Za-z][A-Za-z0-9]{1,9}\b)|(\b[1-9A-HJ-NP-Za-km-z]{32,44}\b)/g;

  const segments: MessageSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, idx) });
    }

    const full = match[0];
    if (match[1]) {
      const username = full.slice(1);
      segments.push({
        type: 'mention',
        username,
        isRita: username.toLowerCase() === 'rita',
      });
    } else if (match[2]) {
      segments.push({
        type: 'cashtag',
        symbol: full.slice(1).toUpperCase(),
        raw: full,
      });
    } else if (match[3] && SOLANA_MINT_REGEX.test(full)) {
      segments.push({
        type: 'mint',
        address: full,
      });
    } else {
      segments.push({ type: 'text', value: full });
    }

    lastIndex = idx + full.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

export function extractTokenReferences(text: string): {
  cashtags: string[];
  mints: string[];
} {
  const cashtags = new Set<string>();
  const mints = new Set<string>();

  for (const match of text.matchAll(CASHTAG_REGEX)) {
    if (match[1]) cashtags.add(match[1].toUpperCase());
  }

  const mintMatches = text.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g) || [];
  for (const candidate of mintMatches) {
    if (SOLANA_MINT_REGEX.test(candidate)) {
      mints.add(candidate);
    }
  }

  return {
    cashtags: Array.from(cashtags),
    mints: Array.from(mints),
  };
}

export function containsRitaMention(text: string): boolean {
  return /(^|\s)@rita\b/i.test(text);
}

/**
 * Matches direct @Rita balance / wallet / portfolio commands so both
 * client and server keep them completely out of shared chat history.
 */
export function isRitaBalanceCommand(text: string): boolean {
  if (!containsRitaMention(text)) return false;
  const cmd = text.replace(/(^|\s)@rita\b[:,\s]*/gi, ' ').trim();
  return (
    /^(show\s+(my\s+)?)?(wallet|balance|balances|portfolio)(\s+please)?$/i.test(
      cmd
    ) || /^my\s+(wallet|balance|balances|portfolio)$/i.test(cmd)
  );
}

const COMMON_BARE_WORDS = new Set([
  'HI', 'HEY', 'YO', 'OK', 'OKAY', 'YES', 'NO', 'NAH', 'YEP', 'NOPE',
  'LOL', 'LMAO', 'OMG', 'WTF', 'BRB', 'GG', 'GM', 'GN', 'TY', 'THX',
  'NICE', 'COOL', 'GOOD', 'GREAT', 'THANKS', 'PLEASE', 'HELP', 'WAIT',
  'WHAT', 'WHY', 'HOW', 'WHO', 'WHEN', 'WHERE', 'DONE', 'SURE', 'TRUE',
  'FALSE', 'ME', 'YOU', 'WE', 'THEY', 'THE', 'AND', 'FOR', 'ARE', 'WAS',
]);

/**
 * Dual-trigger detector for Rita Intelligence:
 * - Returns `ca` mints when a contract address is dropped.
 * - Returns `symbols` for $TICKER cashtags or a standalone dropped ticker (e.g. "PEPE").
 */
export function extractDroppedTokenTriggers(text: string): {
  symbols: string[];
  mints: string[];
} {
  const { cashtags, mints } = extractTokenReferences(text);
  const symbols = new Set<string>(cashtags);

  const trimmed = text.trim();
  if (
    symbols.size === 0 &&
    mints.length === 0 &&
    /^[A-Za-z][A-Za-z0-9]{1,9}$/.test(trimmed)
  ) {
    const upper = trimmed.toUpperCase();
    if (!COMMON_BARE_WORDS.has(upper)) {
      symbols.add(upper);
    }
  }

  return {
    symbols: Array.from(symbols),
    mints,
  };
}
