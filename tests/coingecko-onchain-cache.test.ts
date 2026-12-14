import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile, TokenTechnicalAnalysis, WalletRecord } from '@/types';

const PUMP_MINT = '8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump';
const POOL_ADDR = 'FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7';

const mockProfile: Profile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:cg_test',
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

describe('CoinGecko shared cache, Solana Onchain CA coverage, and safety UI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.COINGECKO_API_TIER;
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    delete process.env.COINGECKO_DEMO_API_KEY;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('supports Demo and Pro tiers, enforces 45s/5m TTLs, LRU eviction, and deduplicates concurrent requests', async () => {
    vi.stubEnv('COINGECKO_API_TIER', 'demo # comment');
    vi.stubEnv('COINGECKO_API_KEY', 'demo-key-123');

    const {
      COINGECKO_LIVE_TTL_MS,
      COINGECKO_META_TTL_MS,
      clearCoinGeckoMemoryCache,
      fetchCoinGecko,
      getCoinGeckoConfig,
      getMemoryCached,
      getOrSetCoinGeckoCache,
      setMemoryCached,
    } = await import('@/lib/coingecko-cache');

    expect(COINGECKO_LIVE_TTL_MS).toBe(45_000);
    expect(COINGECKO_META_TTL_MS).toBe(300_000);

    expect(getCoinGeckoConfig()).toEqual({
      tier: 'demo',
      apiKey: 'demo-key-123',
      baseUrl: 'https://api.coingecko.com/api/v3',
      headerName: 'x-cg-demo-api-key',
    });

    vi.stubEnv('COINGECKO_API_TIER', 'pro');
    vi.stubEnv('COINGECKO_API_KEY', 'pro-key-999');

    expect(getCoinGeckoConfig()).toEqual({
      tier: 'pro',
      apiKey: 'pro-key-999',
      baseUrl: 'https://pro-api.coingecko.com/api/v3',
      headerName: 'x-cg-pro-api-key',
    });

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    await fetchCoinGecko('/ping');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://pro-api.coingecko.com/api/v3/ping',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-cg-pro-api-key': 'pro-key-999',
        }),
      })
    );

    // In-flight deduplication across concurrent group-chat queries
    clearCoinGeckoMemoryCache();
    let resolver!: (v: string) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolver = resolve;
        })
    );
    const p1 = getOrSetCoinGeckoCache('group:key', COINGECKO_LIVE_TTL_MS, fetcher);
    const p2 = getOrSetCoinGeckoCache('group:key', COINGECKO_LIVE_TTL_MS, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    resolver('shared-value');
    await expect(Promise.all([p1, p2])).resolves.toEqual([
      'shared-value',
      'shared-value',
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // LRU eviction respects maxEntries
    setMemoryCached('k1', 1, 10_000, 2);
    setMemoryCached('k2', 2, 10_000, 2);
    expect(getMemoryCached('k1')).toBe(1); // k1 becomes most recent
    setMemoryCached('k3', 3, 10_000, 2); // evicts k2
    expect(getMemoryCached('k2')).toBeNull();
    expect(getMemoryCached('k1')).toBe(1);
    expect(getMemoryCached('k3')).toBe(3);
  });

  it('uses optional Supabase cache fallback and degrades silently when table is missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');

    const maybeSingleMock = vi.fn<
      () => Promise<{
        data: { payload: { cachedFromDb: boolean }; expires_at: string } | null;
        error: { code?: string; message?: string } | null;
      }>
    >(async () => ({
      data: {
        payload: { cachedFromDb: true },
        expires_at: new Date(Date.now() + 30_000).toISOString(),
      },
      error: null,
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              gt: () => ({
                maybeSingle: maybeSingleMock,
              }),
            }),
          }),
          upsert: async () => ({ error: null }),
        }),
      }),
    }));

    const { clearCoinGeckoMemoryCache, getOrSetCoinGeckoCache } = await import(
      '@/lib/coingecko-cache'
    );
    clearCoinGeckoMemoryCache();

    const apiFetcher = vi.fn(async () => ({ cachedFromDb: false }));
    const hit = await getOrSetCoinGeckoCache('sb:hit', 45_000, apiFetcher);
    expect(hit).toEqual({ cachedFromDb: true });
    expect(apiFetcher).not.toHaveBeenCalled();

    // Missing table (42P01) degrades gracefully to fetcher
    clearCoinGeckoMemoryCache();
    maybeSingleMock.mockResolvedValueOnce({
      data: null,
      error: { code: '42P01', message: 'relation "coingecko_cache" does not exist' },
    });
    const miss = await getOrSetCoinGeckoCache('sb:miss', 45_000, apiFetcher);
    expect(miss).toEqual({ cachedFromDb: false });
    expect(apiFetcher).toHaveBeenCalledTimes(1);
  });

  it('resolves DEX/launchpad Solana CA via Onchain API, caches repeated lookups, and suppresses NSFW media', async () => {
    vi.stubEnv('COINGECKO_API_TIER', 'demo');
    vi.stubEnv('COINGECKO_API_KEY', 'demo-key');

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/onchain/networks/solana/tokens/${PUMP_MINT}/info`)) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                name: 'Sketchy Frog',
                symbol: 'SFROG',
                image_url: 'https://example.com/nsfw.png',
                description: 'Explicit unvetted description',
                coingecko_coin_id: null,
                gt_score: 42.5,
                gt_verified: false,
                is_nsfw: true,
                holders: {
                  distribution_percentage: {
                    top_10: '53.4',
                  },
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes(`/onchain/networks/solana/tokens/${PUMP_MINT}`)) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                address: PUMP_MINT,
                name: 'Sketchy Frog',
                symbol: 'SFROG',
                decimals: 6,
                price_usd: '0.00123',
                fdv_usd: '1230000',
                total_reserve_in_usd: '48500',
                volume_usd: { h24: '92000' },
                launchpad_details: {
                  graduation_percentage: 64,
                  completed: false,
                },
              },
              relationships: {
                top_pools: { data: [{ id: `solana_${POOL_ADDR}`, type: 'pool' }] },
              },
            },
            included: [
              {
                id: `solana_${POOL_ADDR}`,
                type: 'pool',
                attributes: {
                  address: POOL_ADDR,
                  price_change_percentage: { h24: '18.4' },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getSolanaTokenByMint } = await import('@/services/coingecko');
    const first = await getSolanaTokenByMint(PUMP_MINT);
    const second = await getSolanaTokenByMint(PUMP_MINT);

    expect(first).not.toBeNull();
    expect(first).toMatchObject({
      mint: PUMP_MINT,
      symbol: 'SFROG',
      name: 'Sketchy Frog',
      coingeckoId: null,
      priceUsd: 0.00123,
      change24h: 18.4,
      fdvUsd: 1230000,
      liquidityUsd: 48500,
      volume24hUsd: 92000,
      gtScore: 42.5,
      gtVerified: false,
      top10HoldersPct: 53.4,
      isNsfw: true,
      logoUrl: null,
      description: null,
      isBondingCurve: true,
      topPoolAddress: POOL_ADDR,
    });
    expect(second).toEqual(first);
    // Only 2 API calls total (token + info), second lookup served from 45s shared cache
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('degrades gracefully when /info returns 403 plan-gated or null fields', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/onchain/networks/solana/tokens/${PUMP_MINT}/info`)) {
        return new Response(JSON.stringify({ error: 'Pro plan required' }), {
          status: 403,
        });
      }
      if (url.includes(`/onchain/networks/solana/tokens/${PUMP_MINT}`)) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                address: PUMP_MINT,
                name: 'Calm DEX Token',
                symbol: 'CALM',
                price_usd: '0.25',
                fdv_usd: '5000000',
                total_reserve_in_usd: '120000',
                launchpad_details: null,
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getSolanaTokenByMint } = await import('@/services/coingecko');
    const snap = await getSolanaTokenByMint(PUMP_MINT);

    expect(snap).not.toBeNull();
    expect(snap?.symbol).toBe('CALM');
    expect(snap?.priceUsd).toBe(0.25);
    expect(snap?.liquidityUsd).toBe(120000);
    expect(snap?.gtVerified).toBeNull();
    expect(snap?.top10HoldersPct).toBeNull();
    expect(snap?.isBondingCurve).toBe(false);
  });

  it('routes pasted Solana CA directly to analysis fast path in @Rita command router', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: PUMP_MINT,
        symbol: 'LAUNCH',
        name: 'Launch Coin',
        logoUrl: null,
        coingeckoId: null,
        network: 'solana',
        decimals: 6,
        priceUsd: 0.0042,
        change24h: 12.5,
        marketCapUsd: null,
        fdvUsd: 420000,
        volume24hUsd: 80000,
        liquidityUsd: 35000,
        gtScore: 68,
        gtVerified: true,
        top10HoldersPct: 24.5,
        isNsfw: false,
        launchpadDetails: { graduationPercentage: 72, completed: false },
        isBondingCurve: true,
        lastUpdated: new Date().toISOString(),
      }),
      getTokenOhlc: vi.fn().mockResolvedValue([]),
      getTokenMarketChart: vi.fn().mockResolvedValue(null),
      searchSolanaTokens: vi.fn().mockResolvedValue([]),
      getUsdPricesByMints: vi.fn().mockResolvedValue({}),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({ insert: async () => ({ error: null }) }),
      }),
    }));

    const { runRitaAgent } = await import('@/services/ai');
    const res = await runRitaAgent({
      prompt: `@Rita ${PUMP_MINT}`,
      conversationId: '77777777-7777-4777-8777-777777777777',
      conversationType: 'group',
      recentMessages: [],
      requester: mockProfile,
      requesterWallet: mockWallet,
    });

    expect(res.providerUsed).toBe('analysis:coingecko+groq');
    expect(res.metadata).toMatchObject({
      kind: 'agent_response',
      toolUsed: 'get_token_analysis',
      analysis: {
        mint: PUMP_MINT,
        gtVerified: true,
        top10HoldersPct: 24.5,
        isBondingCurve: true,
      },
    });
  });

  it('renders CoinGecko/GeckoTerminal links, NSFW placeholder, and calm safety strip above Buy button', async () => {
    const { CoinGeckoLink } = await import('@/components/ui/CoinGeckoLink');
    const { TokenLogo } = await import('@/components/shared/TokenLogo');
    const { TokenSafetyStrip } = await import(
      '@/components/tokens/TokenSafetyStrip'
    );
    const { AgentAnalysisCard } = await import(
      '@/components/agent/AgentCards'
    );

    // 1. CoinGecko link vs GeckoTerminal fallback
    const cgHtml = renderToStaticMarkup(
      React.createElement(CoinGeckoLink, {
        coinId: 'solana',
        mintAddress: PUMP_MINT,
      })
    );
    expect(cgHtml).toContain('https://www.coingecko.com/en/coins/solana');

    const gtHtml = renderToStaticMarkup(
      React.createElement(CoinGeckoLink, {
        coinId: null,
        mintAddress: PUMP_MINT,
      })
    );
    expect(gtHtml).toContain(
      `https://www.geckoterminal.com/solana/tokens/${PUMP_MINT}`
    );

    // 2. NSFW TokenLogo hides <img> behind muted placeholder
    const nsfwLogoHtml = renderToStaticMarkup(
      React.createElement(TokenLogo, {
        logoUrl: 'https://example.com/nsfw.png',
        symbol: 'NSFW',
        isNsfw: true,
      })
    );
    expect(nsfwLogoHtml).not.toContain('<img');
    expect(nsfwLogoHtml).toContain('image hidden');

    // 3. Safety strip states
    const sketchyHtml = renderToStaticMarkup(
      React.createElement(TokenSafetyStrip, {
        gtVerified: false,
        top10HoldersPct: 48.2,
        launchpadDetails: { graduationPercentage: 55, completed: false },
        isBondingCurve: true,
      })
    );
    expect(sketchyHtml).toContain('Unverified');
    expect(sketchyHtml).toContain('Top 10 hold 48.2%');
    expect(sketchyHtml).toContain('text-warning');
    expect(sketchyHtml).toContain('Bonding curve');

    const verifiedHtml = renderToStaticMarkup(
      React.createElement(TokenSafetyStrip, {
        gtVerified: true,
        top10HoldersPct: 22.0,
        launchpadDetails: null,
        isBondingCurve: false,
      })
    );
    expect(verifiedHtml).toContain('GT Verified');
    expect(verifiedHtml).toContain('Top 10 hold 22%');
    expect(verifiedHtml).not.toContain('text-warning');
    expect(verifiedHtml).not.toContain('Bonding curve');

    // 4. AgentAnalysisCard places safety strip above Buy button & links GeckoTerminal
    const analysis: TokenTechnicalAnalysis = {
      mint: PUMP_MINT,
      symbol: 'PUMP',
      name: 'Pump Token',
      coingeckoId: null,
      priceUsd: 0.001,
      change24h: 5.5,
      change7d: null,
      marketCapUsd: null,
      fdvUsd: 100000,
      volume24hUsd: 25000,
      liquidityUsd: 15000,
      supportZone: null,
      resistanceZone: null,
      ma7d: null,
      rsi14: null,
      bias: 'Neutral',
      bullets: ['Bullet 1', 'Bullet 2', 'Bullet 3'],
      candles: [],
      lastUpdated: new Date().toISOString(),
      gtVerified: false,
      top10HoldersPct: 44.5,
      isNsfw: true,
      launchpadDetails: { graduationPercentage: 40, completed: false },
      isBondingCurve: true,
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(AgentAnalysisCard, {
        analysis,
        onOpenToken: () => {},
        onCompare: () => {},
      })
    );
    const stripIndex = cardHtml.indexOf('Top 10 hold 44.5%');
    const buyIndex = cardHtml.indexOf('>Buy<');
    expect(stripIndex).toBeGreaterThan(-1);
    expect(buyIndex).toBeGreaterThan(stripIndex);
    expect(cardHtml).toContain('Bonding curve');
    expect(cardHtml).toContain(
      `https://www.geckoterminal.com/solana/tokens/${PUMP_MINT}`
    );
    expect(cardHtml).not.toContain('<img');
  });
});
