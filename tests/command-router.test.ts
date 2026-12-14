import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import type { Profile, WalletRecord } from '@/types';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const mockProfile: Profile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:router_test',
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

describe('@Rita deterministic command router & zero-LLM fast paths', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
  });

  it('bypasses LLM completely for @Rita balance and enforces group privacy', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 120,
        hasUnpricedTokens: false,
        solBalance: 1.5,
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
    const res = await runRitaAgent({
      prompt: '@Rita balance',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.providerUsed).toBe('deterministic:balance');
    expect(res.isPrivateToRequester).toBe(true);
    expect(res.isEphemeral).toBe(true);
    expect(res.metadata).toMatchObject({
      kind: 'agent_response',
      toolUsed: 'get_wallet_balance',
    });
  });

  it('bypasses LLM completely for @Rita discussed and aggregates metadata.tokens', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn(),
      getTokenMarketChart: vi.fn(),
      searchSolanaTokens: vi.fn(),
      getUsdPricesByMints: vi.fn().mockResolvedValue({
        [NATIVE_SOL_MINT]: { priceUsd: 65, change24h: 2.1 },
        [BONK_MINT]: { priceUsd: 0.00002, change24h: -1.4 },
      }),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => {
          if (table === 'messages') {
            return {
              select: () => ({
                eq: () => ({
                  is: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            content: 'Watching $SOL and $BONK',
                            metadata: {
                              tokens: [
                                { mint: NATIVE_SOL_MINT, symbol: 'SOL', name: 'Solana' },
                                { mint: BONK_MINT, symbol: 'BONK', name: 'Bonk' },
                              ],
                            },
                            created_at: '2026-12-04T12:00:00Z',
                          },
                          {
                            content: 'More $SOL momentum',
                            metadata: {
                              tokens: [
                                { mint: NATIVE_SOL_MINT, symbol: 'SOL', name: 'Solana' },
                              ],
                            },
                            created_at: '2026-12-04T12:05:00Z',
                          },
                        ],
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
      }),
    }));

    const { runRitaAgent } = await import('@/services/ai');
    const res = await runRitaAgent({
      prompt: '@Rita discussed',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.providerUsed).toBe('deterministic:discussed');
    expect(res.isPrivateToRequester).toBe(false);
    const meta = res.metadata as { discussedTokens?: Array<{ symbol: string; mentionCount: number }> };
    expect(meta.discussedTokens?.[0]).toMatchObject({ symbol: 'SOL', mentionCount: 2 });
    expect(meta.discussedTokens?.[1]).toMatchObject({ symbol: 'BONK', mentionCount: 1 });
  });

  it('bypasses LLM completely for @Rita compare $SOL $BONK', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockImplementation(async (mint: string) => ({
        mint,
        symbol: mint === NATIVE_SOL_MINT ? 'SOL' : 'BONK',
        name: mint === NATIVE_SOL_MINT ? 'Solana' : 'Bonk',
        logoUrl: null,
        coingeckoId: mint === NATIVE_SOL_MINT ? 'solana' : 'bonk',
        network: 'solana',
        decimals: mint === NATIVE_SOL_MINT ? 9 : 5,
        priceUsd: mint === NATIVE_SOL_MINT ? 65 : 0.00002,
        change24h: 2.0,
        marketCapUsd: 100000000,
        volume24hUsd: 5000000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      })),
      getTokenMarketChart: vi.fn().mockResolvedValue({
        mint: NATIVE_SOL_MINT,
        days: '7',
        points: [
          { timestamp: 1, priceUsd: 60 },
          { timestamp: 2, priceUsd: 65 },
        ],
        lastUpdated: new Date().toISOString(),
      }),
      searchSolanaTokens: vi.fn(),
      getUsdPricesByMints: vi.fn(),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({ insert: async () => ({ error: null }) }),
      }),
    }));

    const { runRitaAgent } = await import('@/services/ai');
    const res = await runRitaAgent({
      prompt: '@Rita compare $SOL $BONK',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.providerUsed).toBe('deterministic:compare');
    expect(res.isPrivateToRequester).toBe(false);
    expect(res.metadata).toMatchObject({
      kind: 'agent_response',
      toolUsed: 'compare_tokens',
    });
  });

  it('rejects off-topic prompts immediately with 0 LLM tokens and private hint', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { runRitaAgent } = await import('@/services/ai');
    const res = await runRitaAgent({
      prompt: '@Rita tell me a joke',
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.providerUsed).toBe('deterministic:rejected_off_topic');
    expect(res.isPrivateToRequester).toBe(true);
    expect(res.replyText).toContain('@Rita balance');
  });

  it('computes OHLC support/resistance, MA7, RSI14, and passes only compact stats to Groq', async () => {
    const now = Date.now();
    const candles = Array.from({ length: 24 }, (_, i) => ({
      timestamp: now - (24 - i) * 24 * 60 * 60 * 1000,
      open: 55 + i * 0.4,
      high: 56 + i * 0.45,
      low: 54 + i * 0.35,
      close: 55.5 + i * 0.42,
    }));

    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: NATIVE_SOL_MINT,
        symbol: 'SOL',
        name: 'Solana',
        logoUrl: null,
        coingeckoId: 'solana',
        network: 'solana',
        decimals: 9,
        priceUsd: 65,
        change24h: 3.5,
        change7d: 7.2,
        marketCapUsd: 35000000000,
        volume24hUsd: 2000000000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      }),
      getTokenOhlc: vi.fn().mockResolvedValue(candles),
    }));

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  'SOL trades above its 7-day moving average with positive 24h momentum.',
                  '30-day support rests near $54 while resistance sits near $66.',
                  '14-period RSI signals healthy upward strength without extreme overextension.',
                ]),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { analyzeSolanaToken } = await import('@/services/coingecko/analysis');
    const { analysis } = await analyzeSolanaToken(NATIVE_SOL_MINT);

    expect(analysis.bias).toBe('Bullish');
    expect(analysis.supportZone).not.toBeNull();
    expect(analysis.resistanceZone).not.toBeNull();
    expect(analysis.ma7d).not.toBeNull();
    expect(analysis.rsi14).not.toBeNull();
    expect(analysis.bullets).toHaveLength(3);

    // Ensure raw candle arrays were NOT sent to Groq
    const groqBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(groqBody.messages[1].content).not.toContain('"candles"');
  });
});
