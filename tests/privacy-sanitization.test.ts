import { describe, expect, it, vi } from 'vitest';
import {
  sanitizeChatMessage,
  sanitizeImageUrl,
  sanitizeTokenLabel,
} from '@/lib/security/sanitize';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

describe('Chat privacy & metadata sanitization', () => {
  it('strips signatures, Solscan URLs, and wallet addresses while preserving token mints', () => {
    const raw = {
      id: 'msg_1',
      content: `Check ${BONK_MINT}`,
      sender: {
        id: 'u_1',
        username: 'alice',
        display_name: 'Alice',
        avatar_color: '#1F8A5B',
        biography: '',
        public_address: '3tmAxTsLyZ9fcbGG6RE7nqBEjzdLaRXHe8cJW7PUk9g1',
      },
      metadata: {
        kind: 'tx_receipt',
        inputMint: NATIVE_SOL_MINT,
        outputMint: BONK_MINT,
        signature: '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQU',
        transaction_signature: '5VERv8...',
        explorerUrl: 'https://solscan.io/tx/5VERv8...',
        sender_address: '3tmAxTsLyZ9fcbGG6RE7nqBEjzdLaRXHe8cJW7PUk9g1',
        recipient_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        destinationAddress: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        tokens: [{ mint: BONK_MINT, symbol: 'BONK', name: 'Bonk' }],
      },
    };

    const clean = sanitizeChatMessage(raw);
    const json = JSON.stringify(clean);

    expect(json).not.toContain('solscan.io');
    expect(json).not.toContain('5VERv8');
    expect(json).not.toContain('3tmAxTsLyZ9fcbGG6RE7nqBEjzdLaRXHe8cJW7PUk9g1');
    expect(json).not.toContain('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
    expect(json).not.toContain('public_address');

    // Token contract/mint addresses MUST be preserved
    expect(json).toContain(BONK_MINT);
    expect(json).toContain(NATIVE_SOL_MINT);
  });

  it('sanitizes untrusted token image URLs and labels', () => {
    expect(sanitizeImageUrl('https://coin-images.coingecko.com/sol.png')).toBe(
      'https://coin-images.coingecko.com/sol.png'
    );
    expect(sanitizeImageUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeImageUrl('http://insecure.example.com/a.png')).toBeNull();
    expect(sanitizeTokenLabel('<script>BONK</script>')).toBe('scriptBONK/script');
  });

  it('rejects unauthenticated requests to /api/wallet/transactions with 401', async () => {
    vi.resetModules();
    const { GET } = await import('@/app/api/wallet/transactions/route');
    const req = new Request('http://localhost:3000/api/wallet/transactions');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });
});
