import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USDC_MINT } from '@/lib/constants/tokens';
import {
  inferredPattern,
  unavailableEvidence,
  verifiedFact,
} from '@/lib/intelligence/evidence';
import { computeRulesBasedRiskAssessment } from '@/lib/intelligence/risk-score';
import { extractDroppedTokenTriggers } from '@/lib/tokens/mentions';
import type { MintSecurityInfo, TokenSnapshot } from '@/types';

describe('Dual-trigger token detection (Symbol vs CA)', () => {
  it('detects $TICKER cashtags and standalone dropped symbols without linking common words', () => {
    expect(extractDroppedTokenTriggers('$PEPE')).toEqual({
      symbols: ['PEPE'],
      mints: [],
    });
    expect(extractDroppedTokenTriggers('PEPE')).toEqual({
      symbols: ['PEPE'],
      mints: [],
    });
    expect(extractDroppedTokenTriggers('thanks')).toEqual({
      symbols: [],
      mints: [],
    });
    expect(extractDroppedTokenTriggers('hello world')).toEqual({
      symbols: [],
      mints: [],
    });
  });

  it('detects dropped contract addresses (CA) separately from symbols', () => {
    const ca = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
    expect(extractDroppedTokenTriggers(ca)).toEqual({
      symbols: [],
      mints: [ca],
    });
  });
});

describe('Evidence layer helpers', () => {
  it('distinguishes verified_fact, inferred_pattern, and unavailable', () => {
    const ts = '2026-12-12T12:00:00.000Z';
    const vf = verifiedFact(42, 'CoinGecko Pro Onchain API', ts, 'high');
    expect(vf.value).toBe(42);
    expect(vf.evidence.classification).toBe('verified_fact');
    expect(vf.evidence.source).toBe('CoinGecko Pro Onchain API');
    expect(vf.evidence.retrievedAt).toBe(ts);

    const ip = inferredPattern('High concentration', 'Rita Rules Engine', ts, 'medium');
    expect(ip.evidence.classification).toBe('inferred_pattern');

    const un = unavailableEvidence<number>('CoinGecko Pro Onchain API', 'Not returned', ts);
    expect(un.value).toBeNull();
    expect(un.evidence.classification).toBe('unavailable');
    expect(un.evidence.limitations).toBe('Not returned');
  });
});

describe('Rules-based risk scoring engine', () => {
  const baseSecurity: MintSecurityInfo = {
    isMintAccount: true,
    mintAuthority: null,
    freezeAuthority: null,
    supply: '1000000000',
    decimals: 6,
    gtScore: 84,
    gtVerified: true,
    isNsfw: false,
    honeypotSignal: 'none_detected',
    evidence: {
      classification: 'verified_fact',
      source: 'Solana Mainnet RPC',
      retrievedAt: '2026-12-12T12:00:00.000Z',
      confidence: 'high',
    },
  };

  it('scores healthy, liquid, renounced-authority tokens as Healthy', () => {
    const snap: TokenSnapshot = {
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      symbol: 'JUP',
      name: 'Jupiter',
      logoUrl: null,
      coingeckoId: 'jupiter-exchange-solana',
      network: 'solana',
      decimals: 6,
      priceUsd: 1.12,
      change24h: 4.5,
      marketCapUsd: 1_500_000_000,
      volume24hUsd: 80_000_000,
      liquidityUsd: 12_000_000,
      gtScore: 88,
      gtVerified: true,
      top10HoldersPct: 22,
      isNsfw: false,
      lastUpdated: '2026-12-12T12:00:00.000Z',
    };

    const res = computeRulesBasedRiskAssessment({
      snapshot: snap,
      security: baseSecurity,
    });
    expect(res.tier).toBe('Healthy');
    expect(res.score).toBeGreaterThanOrEqual(70);
    expect(res.evidence.classification).toBe('inferred_pattern');
  });

  it('scores illiquid, concentrated, active-authority tokens as Risk', () => {
    const snap: TokenSnapshot = {
      mint: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
      symbol: 'SCAM',
      name: 'Risky Token',
      logoUrl: null,
      coingeckoId: null,
      network: 'solana',
      decimals: 6,
      priceUsd: 0.0001,
      change24h: -45,
      marketCapUsd: 100_000,
      volume24hUsd: 2_000,
      liquidityUsd: 1_500,
      gtScore: 28,
      gtVerified: false,
      top10HoldersPct: 78,
      isNsfw: true,
      lastUpdated: '2026-12-12T12:00:00.000Z',
    };

    const res = computeRulesBasedRiskAssessment({
      snapshot: snap,
      security: {
        ...baseSecurity,
        mintAuthority: '11111111111111111111111111111111',
        freezeAuthority: '11111111111111111111111111111111',
      },
    });
    expect(res.tier).toBe('Risk');
    expect(res.score).toBeLessThan(40);
  });

  it('does not penalize canonical USDC for standard issuer authorities', () => {
    const snap: TokenSnapshot = {
      mint: USDC_MINT,
      symbol: 'USDC',
      name: 'USD Coin',
      logoUrl: null,
      coingeckoId: 'usd-coin',
      network: 'solana',
      decimals: 6,
      priceUsd: 1.0,
      change24h: 0.01,
      marketCapUsd: 40_000_000_000,
      volume24hUsd: 5_000_000_000,
      liquidityUsd: 500_000_000,
      gtScore: 95,
      gtVerified: true,
      top10HoldersPct: 20,
      lastUpdated: '2026-12-12T12:00:00.000Z',
    };

    const res = computeRulesBasedRiskAssessment({
      snapshot: snap,
      security: {
        ...baseSecurity,
        mintAuthority: '2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9',
        freezeAuthority: '3sNBr7kMccME5D55xNgsmPizS3B5W5kQ2qS9vF3A1a1A',
      },
    });
    expect(res.tier).toBe('Healthy');
  });
});

describe('Auth guard on Autopsy & Stream API routes', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('rejects unauthenticated requests to /api/tokens/[mint]/autopsy with 401', async () => {
    const { GET } = await import('@/app/api/tokens/[mint]/autopsy/route');
    const req = new Request(`http://localhost:3000/api/tokens/${USDC_MINT}/autopsy`);
    const res = await GET(req, { params: Promise.resolve({ mint: USDC_MINT }) });
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated requests to /api/tokens/[mint]/stream with 401', async () => {
    const { GET } = await import('@/app/api/tokens/[mint]/stream/route');
    const req = new Request(`http://localhost:3000/api/tokens/${USDC_MINT}/stream`);
    const res = await GET(req, { params: Promise.resolve({ mint: USDC_MINT }) });
    expect(res.status).toBe(401);
  });
});
