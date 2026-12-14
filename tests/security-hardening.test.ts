import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeExplorerUrl, sanitizeImageUrl } from '@/lib/security/sanitize';
import { escapePostgrestLike } from '@/lib/validation';

vi.mock('@/services/privy/server', () => ({
  verifyPrivyAccessToken: vi.fn(async () => ({
    privyUserId: 'did:privy:security_test_user',
  })),
  fetchPrivySolanaEmbeddedWallet: vi.fn(async () => ({
    walletId: 'pw_test',
    address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
  })),
}));

const mockState = vi.hoisted(() => ({
  profile: {
    id: '11111111-1111-4111-8111-111111111111',
    privy_user_id: 'did:privy:security_test_user',
    username: 'sec_tester',
    display_name: 'Sec Tester',
    avatar_color: '#1F8A5B',
    biography: '',
    created_at: new Date().toISOString(),
  },
  wallet: {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: '11111111-1111-4111-8111-111111111111',
    provider: 'privy',
    provider_wallet_id: 'pw_test',
    public_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
    network: 'solana-mainnet',
    created_at: new Date().toISOString(),
  },
}));

vi.mock('@/lib/database/supabase', () => ({
  getSupabaseAdmin: vi.fn(() => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === 'profiles') return { data: mockState.profile, error: null };
            if (table === 'wallets') return { data: mockState.wallet, error: null };
            return { data: null, error: null };
          },
        }),
      }),
    }),
  })),
}));

describe('Pre-deployment security hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unsafe javascript: and http: schemes in sanitizeImageUrl & sanitizeExplorerUrl', () => {
    expect(sanitizeImageUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeImageUrl('http://example.com/a.png')).toBeNull();
    expect(sanitizeImageUrl('https://assets.coingecko.com/coin.png')).toBe(
      'https://assets.coingecko.com/coin.png'
    );

    expect(sanitizeExplorerUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExplorerUrl('https://evil.example/tx/abc')).toBeNull();
    expect(sanitizeExplorerUrl('https://solscan.io/tx/5abc123')).toBe(
      'https://solscan.io/tx/5abc123'
    );
  });

  it('strips PostgREST filter injection characters from user search queries', () => {
    expect(escapePostgrestLike('alice,id.eq.123)%_*')).toBe('aliceid.eq.123');
  });

  it('rejects chat messages over 1,000 characters via Zod on /api/messages', async () => {
    const { POST } = await import('@/app/api/messages/route');
    const req = new Request('http://localhost/api/messages', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        conversationId: '33333333-3333-4333-8333-333333333333',
        messageType: 'text',
        content: 'a'.repeat(1001),
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/1,000/);
  });

  it('rejects negative and non-finite amounts on /api/transactions/prepare before external calls', async () => {
    const { POST } = await import('@/app/api/transactions/prepare/route');

    const negReq = new Request('http://localhost/api/transactions/prepare', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'buy',
        mintAddress: 'So11111111111111111111111111111111111111112',
        amount: -5,
        amountUnit: 'usd',
      }),
    });
    const negRes = await POST(negReq);
    expect(negRes.status).toBe(400);

    const nanReq = new Request('http://localhost/api/transactions/prepare', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'p2p_transfer',
        mintAddress: 'So11111111111111111111111111111111111111112',
        amount: 'not-a-number',
        recipientUsername: 'bob',
      }),
    });
    const nanRes = await POST(nanReq);
    expect(nanRes.status).toBe(400);
  });

  it('enforces 429 rate limiting on protected token routes', async () => {
    const { GET } = await import('@/app/api/tokens/trending/route');
    let hit429 = false;
    for (let i = 0; i < 65; i++) {
      const req = new Request('http://localhost/api/tokens/trending', {
        headers: { Authorization: 'Bearer test-token' },
      });
      const res = await GET(req);
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
