import { beforeEach, describe, expect, it, vi } from 'vitest';

const messageInsertMock = vi.fn();
const broadcastMock = vi.fn();

const mockState = vi.hoisted(() => ({
  profile: {
    id: '11111111-1111-4111-8111-111111111111',
    privy_user_id: 'did:privy:priv_bal_user',
    username: 'alice',
    display_name: 'Alice',
    avatar_color: '#1F8A5B',
    biography: '',
    created_at: new Date().toISOString(),
  },
  wallet: {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: '11111111-1111-4111-8111-111111111111',
    provider: 'privy',
    provider_wallet_id: 'pw_1',
    public_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
    network: 'solana-mainnet',
    created_at: new Date().toISOString(),
  },
}));

vi.mock('@/services/privy/server', () => ({
  verifyPrivyAccessToken: vi.fn(async () => ({
    privyUserId: mockState.profile.privy_user_id,
  })),
}));

vi.mock('@/services/messaging/realtime', () => ({
  broadcastRealtimeEvent: broadcastMock,
}));

vi.mock('@/services/solana', () => ({
  getWalletPortfolio: vi.fn(async () => ({
    publicAddress: mockState.wallet.public_address,
    network: 'solana-mainnet',
    totalUsdValue: 250.5,
    hasUnpricedTokens: false,
    solBalance: 2.5,
    holdings: [],
    lastUpdated: new Date().toISOString(),
  })),
  verifySolanaTransactionOnChain: vi.fn(),
  isVerifiedSplMint: vi.fn(),
}));

vi.mock('@/lib/database/supabase', () => ({
  getSupabaseAdmin: vi.fn(() => ({
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockState.profile, error: null }),
            }),
          }),
        };
      }
      if (table === 'wallets') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockState.wallet, error: null }),
            }),
          }),
        };
      }
      if (table === 'conversation_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'mem_1' }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'conversations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: '33333333-3333-4333-8333-333333333333', type: 'group' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'messages') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({
                order: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
          insert: messageInsertMock,
        };
      }
      return {
        insert: async () => ({ error: null }),
      };
    },
  })),
}));

describe('Group chat @Rita balance ephemeral privacy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('never inserts into messages or broadcasts Realtime when calling /api/agent with @Rita balance', async () => {
    const { POST } = await import('@/app/api/agent/route');
    const req = new Request('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        conversationId: '33333333-3333-4333-8333-333333333333',
        prompt: '@Rita balance',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ephemeral).toBe(true);
    expect(body.type).toBe('private_balance');
    expect(body.message).toBeNull();
    expect(body.balance?.totalUsdValue).toBe(250.5);
    expect(messageInsertMock).not.toHaveBeenCalled();
    expect(broadcastMock).not.toHaveBeenCalled();
  });

  it('never inserts trigger prompt or balance result into messages when calling /api/messages with @Rita balance', async () => {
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
        content: '@Rita balance',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ephemeral).toBe(true);
    expect(body.type).toBe('private_balance');
    expect(body.message).toBeNull();
    expect(body.agentMessage).toBeNull();
    expect(body.balance?.solBalance).toBe(2.5);
    expect(messageInsertMock).not.toHaveBeenCalled();
    expect(broadcastMock).not.toHaveBeenCalled();
  });
});
