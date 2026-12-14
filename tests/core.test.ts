import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  containsRitaMention,
  extractTokenReferences,
  parseMessageSegments,
} from '@/lib/tokens/mentions';
import {
  isValidSolanaAddress,
  isValidUsername,
  normalizeUsername,
} from '@/lib/validation';
import { formatCompactUsd, formatUsdPrice } from '@/lib/format';
import { NATIVE_SOL_MINT, USDC_MINT } from '@/lib/constants/tokens';

describe('Token mention detection (Section 5.1)', () => {
  it('detects explicit $TICKER cashtags and valid Solana mints without linking bare words', () => {
    const text =
      'Hey ME and CAT, check out $BONK and DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 or POP and WIF with @Rita';
    const segments = parseMessageSegments(text);

    const cashtags = segments.filter((s) => s.type === 'cashtag');
    const mints = segments.filter((s) => s.type === 'mint');
    const mentions = segments.filter((s) => s.type === 'mention');

    expect(cashtags).toHaveLength(1);
    expect(cashtags[0]).toMatchObject({ type: 'cashtag', symbol: 'BONK', raw: '$BONK' });

    expect(mints).toHaveLength(1);
    expect(mints[0]).toMatchObject({
      type: 'mint',
      address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    });

    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({
      type: 'mention',
      username: 'Rita',
      isRita: true,
    });

    // Bare English words ME, CAT, POP, WIF must remain plain text
    const textContent = segments
      .filter((s) => s.type === 'text')
      .map((s) => (s as { type: 'text'; value: string }).value)
      .join('');
    expect(textContent).toContain('ME');
    expect(textContent).toContain('CAT');
    expect(textContent).toContain('POP');
    expect(textContent).toContain('WIF');
  });

  it('extracts cashtags and mints cleanly', () => {
    const refs = extractTokenReferences(
      `Buy $sol or $jup at ${USDC_MINT}`
    );
    expect(refs.cashtags).toEqual(['SOL', 'JUP']);
    expect(refs.mints).toEqual([USDC_MINT]);
  });

  it('detects @Rita mentions case-insensitively', () => {
    expect(containsRitaMention('@Rita analyse $BONK')).toBe(true);
    expect(containsRitaMention('hey @rita show my balance')).toBe(true);
    expect(containsRitaMention('email@rita.com')).toBe(false);
  });
});

describe('Validation & formatting guardrails', () => {
  it('validates and normalizes usernames strictly', () => {
    expect(normalizeUsername(' @Alex_99 ')).toBe('alex_99');
    expect(isValidUsername('alex_99')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('bad-user!')).toBe(false);
  });

  it('validates Solana base58 addresses', () => {
    expect(isValidSolanaAddress(NATIVE_SOL_MINT)).toBe(true);
    expect(isValidSolanaAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe(
      true
    );
    expect(isValidSolanaAddress('0x1234567890abcdef')).toBe(false);
    expect(isValidSolanaAddress('short')).toBe(false);
  });

  it('never fabricates $0.00 for unavailable market metrics', () => {
    expect(formatUsdPrice(null)).toBe('Unavailable');
    expect(formatUsdPrice(undefined)).toBe('Unavailable');
    expect(formatCompactUsd(null)).toBe('Unavailable');
  });
});

describe('Privy auth guard on protected routes', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('rejects unauthenticated requests to /api/wallet with 401', async () => {
    const { GET } = await import('@/app/api/wallet/route');
    const req = new Request('http://localhost:3000/api/wallet');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated requests to /api/messages with 401', async () => {
    const { GET } = await import('@/app/api/messages/route');
    const req = new Request(
      'http://localhost:3000/api/messages?conversationId=00000000-0000-4000-8000-000000000000'
    );
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated requests to /api/transactions/build with 401', async () => {
    const { POST } = await import('@/app/api/transactions/build/route');
    const req = new Request('http://localhost:3000/api/transactions/build', {
      method: 'POST',
      body: JSON.stringify({ transactionId: '00000000-0000-4000-8000-000000000000' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });
});
