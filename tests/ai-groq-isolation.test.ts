import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile, WalletRecord } from '@/types';

const mockProfile: Profile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:test_groq',
  username: 'alice',
  display_name: 'Alice',
  avatar_color: '#1F8A5B',
  biography: '',
  created_at: new Date().toISOString(),
};

const mockWallet: WalletRecord = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: mockProfile.id,
  provider: 'privy',
  provider_wallet_id: 'pw_1',
  public_address: '11111111111111111111111111111111',
  network: 'solana-mainnet',
  created_at: new Date().toISOString(),
};

describe('@Rita Groq primary + fallback + group isolation', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
  });

  it('calls Groq openai/gpt-oss-120b with tools and falls back to openai/gpt-oss-20b on 429', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('rate limited', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: {
                        name: 'get_wallet_balance',
                        arguments: '{}',
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: 'You hold 1.25 SOL ($250.00).',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 250,
        hasUnpricedTokens: false,
        solBalance: 1.25,
        holdings: [],
        lastUpdated: new Date().toISOString(),
      }),
      verifySolanaTransactionOnChain: vi.fn(),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          insert: async () => ({ error: null }),
        }),
      }),
    }));

    const { runRitaAgent } = await import('@/services/ai');
    const result = await runRitaAgent({
      prompt: '@Rita check how much solana is sitting in my wallet right now',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [{ senderUsername: 'bob', content: 'gm!' }],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(result.providerUsed).toBe('groq:openai/gpt-oss-20b');
    expect(result.isPrivateToRequester).toBe(true);
    expect(result.replyText).toContain('1.25 SOL');

    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(firstBody.model).toBe('openai/gpt-oss-120b');
    expect(firstBody.tool_choice).toBe('auto');
    expect(Array.isArray(firstBody.tools)).toBe(true);
    expect(firstBody.messages[1].content).toContain('@bob: gm!');
  });

  it('keeps get_token_analysis public in group chats (visible_to_user_id = null)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      id: 'tc_2',
                      type: 'function',
                      function: {
                        name: 'get_token_analysis',
                        arguments: JSON.stringify({
                          mint_address:
                            'So11111111111111111111111111111111111111112',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: JSON.stringify([
                    'SOL trades above its 7-day average.',
                    'Support sits near $193.',
                    'Momentum remains constructive.',
                  ]),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: 'SOL is trading at $200.00 (+3.2% 24h).',
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: 'So11111111111111111111111111111111111111112',
        symbol: 'SOL',
        name: 'Solana',
        logoUrl: null,
        coingeckoId: 'solana',
        network: 'solana',
        decimals: 9,
        priceUsd: 200,
        change24h: 3.2,
        marketCapUsd: 90000000000,
        volume24hUsd: 4000000000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      }),
      getTokenOhlc: vi.fn().mockResolvedValue([
        { timestamp: 1, open: 194, high: 196, low: 193, close: 195 },
        { timestamp: 2, open: 195, high: 201, low: 194, close: 200 },
      ]),
      getTokenMarketChart: vi.fn().mockResolvedValue({
        mint: 'So11111111111111111111111111111111111111112',
        days: '1',
        points: [{ timestamp: 1, priceUsd: 195 }, { timestamp: 2, priceUsd: 200 }],
        lastUpdated: new Date().toISOString(),
      }),
      searchSolanaTokens: vi.fn(),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          insert: async () => ({ error: null }),
        }),
      }),
    }));

    const { runRitaAgent } = await import('@/services/ai');
    const result = await runRitaAgent({
      prompt: '@Rita what is solana price and market cap outlook?',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(result.providerUsed).toBe('groq:openai/gpt-oss-120b');
    expect(result.isPrivateToRequester).toBe(false);
  });

  it('rejects /api/agent with 403 when user is not a member of conversation_id', async () => {
    vi.doMock('@/lib/auth/session', () => ({
      AuthError: class AuthError extends Error {
        status: number;
        constructor(msg: string, status = 401) {
          super(msg);
          this.status = status;
        }
      },
      requireAuthenticatedUser: vi.fn().mockResolvedValue({
        privyUserId: mockProfile.privy_user_id,
        profile: mockProfile,
        wallet: mockWallet,
      }),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
              maybeSingle: async () => ({
                data: { id: '77777777-7777-4777-8777-777777777777', type: 'group' },
              }),
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/agent/route');
    const req = new Request('http://localhost:3000/api/agent', {
      method: 'POST',
      body: JSON.stringify({
        conversationId: '77777777-7777-4777-8777-777777777777',
        prompt: '@Rita analyse $SOL',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});
