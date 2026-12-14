import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyRwaAssetClass,
  filterSolanaTradableAssets,
  vetCryptoForTrending,
} from '@/services/coingecko/discover';
import type { DiscoverAssetCard, MintSecurityInfo, TokenSnapshot } from '@/types';

describe('Discover Trending crypto vetting criteria', () => {
  const cleanSecurity: MintSecurityInfo = {
    isMintAccount: true,
    mintAuthority: null,
    freezeAuthority: null,
    supply: '1000000000',
    decimals: 6,
    gtScore: 82,
    gtVerified: true,
    isNsfw: false,
    honeypotSignal: 'none_detected',
    evidence: {
      classification: 'verified_fact',
      source: 'Solana Mainnet RPC',
      retrievedAt: '2026-12-12T14:00:00.000Z',
      confidence: 'high',
    },
  };

  it('rejects a pumping token that fails liquidity or authority safety checks', () => {
    const pumpingSketchy: TokenSnapshot = {
      mint: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
      symbol: 'PUMP',
      name: 'Pumping Token',
      logoUrl: null,
      coingeckoId: null,
      network: 'solana',
      decimals: 6,
      priceUsd: 0.05,
      change24h: 420,
      marketCapUsd: 2_000_000,
      volume24hUsd: 800_000,
      liquidityUsd: 4_500,
      gtScore: 42,
      gtVerified: false,
      top10HoldersPct: 75,
      lastUpdated: '2026-12-12T14:00:00.000Z',
    };

    const res = vetCryptoForTrending(pumpingSketchy, {
      ...cleanSecurity,
      mintAuthority: '11111111111111111111111111111111',
    });

    expect(res.qualified).toBe(false);
    expect(res.whyTrending).toContain('Did not qualify');
  });

  it('qualifies a verified, liquid, renounced-authority token with a Why Trending summary', () => {
    const healthy: TokenSnapshot = {
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      symbol: 'JUP',
      name: 'Jupiter',
      logoUrl: null,
      coingeckoId: 'jupiter-exchange-solana',
      network: 'solana',
      decimals: 6,
      priceUsd: 1.15,
      change24h: 3.2,
      marketCapUsd: 1_500_000_000,
      volume24hUsd: 75_000_000,
      liquidityUsd: 10_000_000,
      gtScore: 88,
      gtVerified: true,
      top10HoldersPct: 24,
      lastUpdated: '2026-12-12T14:00:00.000Z',
    };

    const res = vetCryptoForTrending(healthy, cleanSecurity);
    expect(res.qualified).toBe(true);
    expect(res.riskTier).toBe('Healthy');
    expect(res.whyTrending).toContain('Passed vetting:');
  });
});

describe('Auth guard on /api/discover', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('rejects unauthenticated requests to /api/discover with 401', async () => {
    const { GET } = await import('@/app/api/discover/route');
    const req = new Request(
      'http://localhost:3000/api/discover?tab=all&mode=trending&collection=most_traded&q=sol'
    );
    const res = await GET(req);
    expect(res.status).toBe(401);
  });
});

describe('Solana-tradable Discover filtering', () => {
  it('excludes off-Solana and non-Jupiter-routable RWA/Stock/Commodity assets', () => {
    const baseEvidence = {
      classification: 'verified_fact' as const,
      source: 'CoinGecko Pro',
      retrievedAt: '2026-12-12T15:00:00.000Z',
      confidence: 'high' as const,
    };

    const cards: DiscoverAssetCard[] = [
      {
        id: 'off-solana',
        mint: null,
        coingeckoId: 'pax-gold',
        symbol: 'PAXG',
        name: 'PAX Gold',
        logoUrl: null,
        assetClass: 'commodities',
        priceUsd: 2650,
        change24h: 0.4,
        volume24hUsd: 10_000_000,
        marketCapUsd: 500_000_000,
        liquidityUsd: null,
        states: {
          dataAvailable: true,
          tokenized: true,
          issuerVerified: true,
          solanaDeployed: false,
          jupiterTradable: false,
        },
        vetting: { qualified: true, evidence: baseEvidence },
      },
      {
        id: 'solana-no-route',
        mint: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        coingeckoId: null,
        symbol: 'ILLIQ',
        name: 'Illiquid RWA',
        logoUrl: null,
        assetClass: 'rwa',
        priceUsd: null,
        change24h: null,
        volume24hUsd: null,
        marketCapUsd: null,
        liquidityUsd: null,
        states: {
          dataAvailable: false,
          tokenized: true,
          issuerVerified: false,
          solanaDeployed: true,
          jupiterTradable: false,
        },
        vetting: { qualified: false, evidence: baseEvidence },
      },
      {
        id: 'solana-routable',
        mint: 'A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6',
        coingeckoId: 'ondo-us-dollar-yield',
        symbol: 'USDY',
        name: 'Ondo US Dollar Yield',
        logoUrl: null,
        assetClass: 'rwa',
        priceUsd: 1.07,
        change24h: 0.02,
        volume24hUsd: 2_500_000,
        marketCapUsd: 400_000_000,
        liquidityUsd: 1_200_000,
        states: {
          dataAvailable: true,
          tokenized: true,
          issuerVerified: true,
          solanaDeployed: true,
          jupiterTradable: true,
        },
        vetting: { qualified: true, evidence: baseEvidence },
      },
    ];

    const filtered = filterSolanaTradableAssets(cards);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].symbol).toBe('USDY');
    expect(filtered[0].states.solanaDeployed).toBe(true);
    expect(filtered[0].states.jupiterTradable).toBe(true);
  });

  it('classifies Solana tokenized stocks (xStocks, Ondo, PreStocks), ETFs, commodities, and treasury RWAs accurately', () => {
    expect(classifyRwaAssetClass(null, null, 'NVIDIA xStock', 'NVDAx', ['xstocks'])).toBe('stocks');
    expect(classifyRwaAssetClass(null, null, 'Apple (Ondo Tokenized)', 'AAPLon', [])).toBe('stocks');
    expect(classifyRwaAssetClass(null, null, 'SpaceX PreStocks', 'SPACEX', [])).toBe('stocks');
    expect(classifyRwaAssetClass(null, null, 'SP500 xStock', 'SPYx', [])).toBe('etfs');
    expect(classifyRwaAssetClass(null, null, 'Tether Gold', 'XAUT', [])).toBe('commodities');
    expect(classifyRwaAssetClass(null, null, 'Ondo US Dollar Yield', 'USDY', [])).toBe('rwa');
  });
});
