import {
  COINGECKO_LIVE_TTL_MS,
  COINGECKO_META_TTL_MS,
  fetchCoinGecko,
  getOrSetCoinGeckoCache,
} from '@/lib/coingecko-cache';
import { CANONICAL_SOLANA_TOKENS } from '@/lib/constants/tokens';
import { formatCompactUsd } from '@/lib/format';
import { buildEvidenceMeta } from '@/lib/intelligence/evidence';
import { computeRulesBasedRiskAssessment } from '@/lib/intelligence/risk-score';
import { sanitizeImageUrl, sanitizeTokenLabel } from '@/lib/security/sanitize';
import { isValidSolanaAddress } from '@/lib/validation';
import {
  getSolanaTokenByMint,
  getTrendingSolanaTokens,
  getUsdPricesByMints,
  searchSolanaTokens,
} from '@/services/coingecko';
import {
  checkJupiterRouteAvailability,
  checkJupiterRouteWithPrice,
  searchVerifiedJupiterTokens,
  type JupiterVerifiedToken,
} from '@/services/jupiter';
import { getMintSecurityAuthorities } from '@/services/solana';
import type {
  DiscoverAssetCard,
  DiscoverAssetClass,
  DiscoverCollection,
  DiscoverRankingMode,
  DiscoverTab,
  DiscoverVettingSummary,
  MintSecurityInfo,
  TokenSnapshot,
} from '@/types';

const RWA_COVERAGE_LIMITATION =
  'CoinGecko RWA directory covers tracked tokenized assets and is not a complete directory of traditional stock exchanges.';

interface RawNewPoolsRes {
  data?: Array<{
    id?: string;
    attributes?: {
      address?: string;
      name?: string;
      base_token_price_usd?: string | number | null;
      reserve_in_usd?: string | number | null;
      volume_usd?: { h24?: string | number | null } | null;
      price_change_percentage?: { h24?: string | number | null } | null;
      pool_created_at?: string | null;
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
}

interface RawRwaListItem {
  id?: string;
  name?: string;
  symbol?: string;
  asset_class?: string;
  category?: string;
  issuer_id?: string;
  issuer_name?: string;
  coingecko_id?: string;
  platforms?: Record<string, string>;
}

interface RawRwaMarketItem {
  id?: string;
  rwa_id?: string;
  coingecko_id?: string;
  name?: string;
  symbol?: string;
  image?: string;
  asset_class?: string;
  category?: string;
  issuer_id?: string;
  issuer_name?: string;
  issuer_verified?: boolean;
  price_usd?: number | string | null;
  current_price?: number | string | null;
  price_change_percentage_24h?: number | string | null;
  volume_24h_usd?: number | string | null;
  total_volume?: number | string | null;
  market_cap_usd?: number | string | null;
  market_cap?: number | string | null;
  platforms?: Record<string, string>;
  contracts?: Record<string, string>;
  backing?: string;
  structure?: string;
  last_updated?: string;
}

interface RawRwaIssuerItem {
  id?: string;
  name?: string;
  verified?: boolean;
  is_verified?: boolean;
  jurisdiction?: string;
  website?: string;
}

interface RawRwaDetailRes {
  id?: string;
  name?: string;
  symbol?: string;
  asset_class?: string;
  category?: string;
  issuer?: {
    id?: string;
    name?: string;
    verified?: boolean;
  };
  backing?: string;
  legal_structure?: string;
  platforms?: Record<string, string>;
  detail_platforms?: Record<string, { contract_address?: string }>;
}

function numOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

const KNOWN_STOCK_ROOTS = new Set([
  'NVDA', 'AAPL', 'TSLA', 'MSFT', 'AMZN', 'META', 'GOOGL', 'GOOG',
  'COIN', 'MSTR', 'HOOD', 'PLTR', 'CRCL', 'NFLX', 'AMD', 'AVGO',
  'JPM', 'V', 'MA', 'UNH', 'LLY', 'BRK', 'ORCL', 'CRM', 'UBER',
  'ABNB', 'GME', 'AMC', 'BABA', 'TSM', 'ARM', 'INTC', 'DIS', 'KO',
  'PEP', 'WMT', 'COST', 'NKE', 'SBUX', 'BA', 'XOM', 'CVX', 'MCD',
  'SPACEX', 'OPENAI', 'ANTHROPIC', 'STRIPE', 'DATABRICKS', 'XAI',
]);

const KNOWN_ETF_ROOTS = new Set([
  'SPY', 'QQQ', 'IVV', 'VOO', 'TLT', 'GLD', 'SLV', 'CSPX', 'IB01', 'SGOV', 'SHV',
]);

export function classifyRwaAssetClass(
  rawClass?: string | null,
  rawCategory?: string | null,
  name?: string | null,
  symbol?: string | null,
  tags?: string[] | null
): Exclude<DiscoverAssetClass, 'crypto'> {
  const sym = (symbol || '').trim().toUpperCase();
  const symRoot = sym.replace(/(?:X|ON)$/, '').replace(/^R(?=[A-Z]{2,5}$)/, '');
  const tagStr = (tags || []).join(' ');
  const hay = `${rawClass || ''} ${rawCategory || ''} ${name || ''} ${sym} ${tagStr}`.toLowerCase();

  if (
    KNOWN_ETF_ROOTS.has(sym) ||
    KNOWN_ETF_ROOTS.has(symRoot) ||
    /\b(etf|etfs|fund|index|s&p|nasdaq|sp500|cspx|ib01|spy|qqq)\b/.test(hay)
  ) {
    return 'etfs';
  }
  if (/\b(gold|silver|oil|commodity|commodities|paxg|xaut|metal|uranium|copper)\b/.test(hay)) {
    return 'commodities';
  }
  if (/\b(usdy|ousg|usyc|buidl|treasury|t-bill|tbill|dollar yield|money market)\b/.test(hay)) {
    return 'rwa';
  }
  if (
    KNOWN_STOCK_ROOTS.has(sym) ||
    KNOWN_STOCK_ROOTS.has(symRoot) ||
    /(xstock|prestock|dshare|remora|tokenized[- ]stock|equit(?:y|ies)|\bstock\b|\bstocks\b|\bshare\b|\bshares\b)/.test(
      hay
    )
  ) {
    return 'stocks';
  }
  return 'rwa';
}

/**
 * Evaluates a crypto TokenSnapshot + on-chain MintSecurityInfo against Rita's
 * Trending qualification rules. A token does NOT earn Trending just for pumping.
 */
export function vetCryptoForTrending(
  snapshot: TokenSnapshot,
  security: MintSecurityInfo,
  retrievedAt = new Date().toISOString()
): DiscoverVettingSummary {
  const isCanonical = Boolean(CANONICAL_SOLANA_TOKENS[snapshot.mint]);
  const risk = computeRulesBasedRiskAssessment({
    snapshot,
    security,
    retrievedAt,
  });

  const hasMinLiquidity =
    isCanonical ||
    (typeof snapshot.liquidityUsd === 'number' && snapshot.liquidityUsd >= 25_000);
  const hasMinVolume =
    isCanonical ||
    (typeof snapshot.volume24hUsd === 'number' && snapshot.volume24hUsd >= 10_000);
  const concentrationOk =
    isCanonical ||
    snapshot.top10HoldersPct === null ||
    snapshot.top10HoldersPct === undefined ||
    snapshot.top10HoldersPct <= 70;
  const noCriticalAuthorityFlag =
    isCanonical || (!security.mintAuthority && !security.freezeAuthority);
  const notFlaggedNsfw = snapshot.isNsfw !== true;
  const gtScoreOk =
    isCanonical ||
    snapshot.gtScore === null ||
    snapshot.gtScore === undefined ||
    snapshot.gtScore >= 45;

  const qualified =
    risk.score >= 55 &&
    hasMinLiquidity &&
    hasMinVolume &&
    concentrationOk &&
    noCriticalAuthorityFlag &&
    notFlaggedNsfw &&
    gtScoreOk;

  const reasons: string[] = [];
  if (snapshot.gtVerified) reasons.push('GT Verified');
  if (typeof snapshot.liquidityUsd === 'number' && snapshot.liquidityUsd >= 50_000) {
    reasons.push(`${formatCompactUsd(snapshot.liquidityUsd)} DEX liquidity`);
  }
  if (!security.mintAuthority && !security.freezeAuthority && security.isMintAccount) {
    reasons.push('authorities renounced');
  }
  if (typeof snapshot.gtScore === 'number') {
    reasons.push(`GT ${Math.round(snapshot.gtScore)}/100`);
  }
  if (snapshot.isBondingCurve) {
    reasons.push('active bonding curve');
  }

  const whyTrending = qualified
    ? reasons.length > 0
      ? `Passed vetting: ${reasons.slice(0, 3).join(' · ')}.`
      : `Passed Rita risk checks (${risk.score}/100).`
    : `Did not qualify for Trending (${risk.tier} ${risk.score}/100).`;

  return {
    qualified,
    riskTier: risk.tier,
    riskScore: risk.score,
    whyTrending,
    dataLimitation: null,
    evidence: buildEvidenceMeta(
      'inferred_pattern',
      'Rita Intelligence Vetting (CoinGecko Pro + Solana RPC)',
      'high',
      retrievedAt,
      'Qualification requires liquidity depth, authority safety, and rules-based risk score >= 55.'
    ),
  };
}

// ============================================================================
// FEED A: Crypto (CoinGecko Pro Markets, Trending, GeckoTerminal Pools)
// ============================================================================

async function fetchFeedACryptoTrending(): Promise<DiscoverAssetCard[]> {
  const retrievedAt = new Date().toISOString();
  return getOrSetCoinGeckoCache(
    'cg:discover:feedA:trending_v2',
    COINGECKO_LIVE_TTL_MS,
    async () => {
      const rawTrending = await getTrendingSolanaTokens().catch(() => []);
      const candidates = rawTrending.slice(0, 12);

      const evaluated = await Promise.all(
        candidates.map(async (snap): Promise<DiscoverAssetCard | null> => {
          const [enriched, rpcAuth, jupiterTradable] = await Promise.all([
            getSolanaTokenByMint(snap.mint).catch(() => snap),
            getMintSecurityAuthorities(snap.mint),
            checkJupiterRouteAvailability(snap.mint),
          ]);
          const effective = enriched || snap;
          const security: MintSecurityInfo = {
            isMintAccount: rpcAuth.isMint,
            mintAuthority: rpcAuth.mintAuthority,
            freezeAuthority: rpcAuth.freezeAuthority,
            supply: rpcAuth.supply,
            decimals: rpcAuth.decimals ?? effective.decimals,
            gtScore: effective.gtScore ?? null,
            gtVerified: effective.gtVerified ?? null,
            isNsfw: effective.isNsfw ?? null,
            honeypotSignal:
              rpcAuth.freezeAuthority || effective.isNsfw
                ? 'elevated_risk'
                : rpcAuth.isMint
                ? 'none_detected'
                : 'unavailable',
            evidence: buildEvidenceMeta(
              rpcAuth.isMint ? 'verified_fact' : 'unavailable',
              'Solana Mainnet RPC',
              rpcAuth.isMint ? 'high' : 'low',
              retrievedAt
            ),
          };

          const vetting = vetCryptoForTrending(effective, security, retrievedAt);
          if (!vetting.qualified) return null;

          return {
            id: `crypto:${effective.mint}`,
            mint: effective.mint,
            coingeckoId: effective.coingeckoId,
            symbol: effective.symbol,
            name: effective.name,
            logoUrl: effective.logoUrl,
            assetClass: 'crypto',
            chain: 'solana',
            priceUsd: effective.priceUsd,
            change24h: effective.change24h,
            volume24hUsd: effective.volume24hUsd,
            marketCapUsd: effective.marketCapUsd,
            liquidityUsd: effective.liquidityUsd,
            states: {
              dataAvailable: effective.priceUsd !== null,
              tokenized: true,
              issuerVerified: null,
              solanaDeployed: true,
              jupiterTradable,
            },
            vetting,
            snapshot: effective,
          };
        })
      );

      return evaluated
        .filter((c): c is DiscoverAssetCard => c !== null)
        .sort((a, b) => (b.vetting.riskScore ?? 0) - (a.vetting.riskScore ?? 0));
    }
  );
}

async function fetchFeedACryptoMovers(): Promise<DiscoverAssetCard[]> {
  const retrievedAt = new Date().toISOString();
  return getOrSetCoinGeckoCache(
    'cg:discover:feedA:movers_v2',
    COINGECKO_LIVE_TTL_MS,
    async () => {
      const tokens = await getTrendingSolanaTokens().catch(() => []);
      const sorted = tokens
        .slice()
        .sort(
          (a, b) =>
            Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0)
        );

      return Promise.all(
        sorted.map(async (t): Promise<DiscoverAssetCard> => {
          const jupiterTradable = await checkJupiterRouteAvailability(t.mint);
          return {
            id: `mover:${t.mint}`,
            mint: t.mint,
            coingeckoId: t.coingeckoId,
            symbol: t.symbol,
            name: t.name,
            logoUrl: t.logoUrl,
            assetClass: 'crypto',
            chain: 'solana',
            priceUsd: t.priceUsd,
            change24h: t.change24h,
            volume24hUsd: t.volume24hUsd,
            marketCapUsd: t.marketCapUsd,
            liquidityUsd: t.liquidityUsd,
            states: {
              dataAvailable: t.priceUsd !== null,
              tokenized: true,
              issuerVerified: null,
              solanaDeployed: true,
              jupiterTradable,
            },
            vetting: {
              qualified: false,
              dataLimitation:
                'Unfiltered market mover — ranked by 24h price/volume activity with no Rita safety filter.',
              evidence: buildEvidenceMeta(
                'verified_fact',
                'CoinGecko Pro Market Data',
                'high',
                retrievedAt,
                'Pure market activity; no quality or trust filter applied.'
              ),
            },
            snapshot: t,
          };
        })
      );
    }
  );
}

async function fetchFeedANewPools(
  applySafetyFilter = false
): Promise<DiscoverAssetCard[]> {
  const retrievedAt = new Date().toISOString();
  const cacheKey = applySafetyFilter
    ? 'cg:discover:feedA:emerging_v2'
    : 'cg:discover:feedA:new_pools_v2';

  return getOrSetCoinGeckoCache(cacheKey, COINGECKO_LIVE_TTL_MS, async () => {
    try {
      const res = await fetchCoinGecko<RawNewPoolsRes>(
        '/onchain/networks/solana/new_pools?page=1'
      );
      const rawPools = (res.data || []).slice(0, 15);
      const cards: DiscoverAssetCard[] = [];

      for (const pool of rawPools) {
        const attr = pool.attributes || {};
        const rawBase = pool.relationships?.base_token?.data?.id || '';
        const mint = rawBase.startsWith('solana_')
          ? rawBase.slice('solana_'.length)
          : rawBase;
        if (!isValidSolanaAddress(mint)) continue;

        const poolName = sanitizeTokenLabel(attr.name || '', 40) || 'New Token';
        const symbolGuess =
          poolName.split('/')[0]?.trim() || mint.slice(0, 4).toUpperCase();
        const priceUsd = numOrNull(attr.base_token_price_usd);
        const change24h = numOrNull(attr.price_change_percentage?.h24);
        const volume24hUsd = numOrNull(attr.volume_usd?.h24);
        const liquidityUsd = numOrNull(attr.reserve_in_usd);

        if (applySafetyFilter) {
          if (!liquidityUsd || liquidityUsd < 10_000) continue;
          const rpcAuth = await getMintSecurityAuthorities(mint);
          if (rpcAuth.mintAuthority || rpcAuth.freezeAuthority) continue;
        }

        const jupiterTradable = await checkJupiterRouteAvailability(mint);

        const snap: TokenSnapshot = {
          mint,
          symbol:
            sanitizeTokenLabel(symbolGuess, 16) || mint.slice(0, 4).toUpperCase(),
          name: poolName,
          logoUrl: null,
          coingeckoId: null,
          network: 'solana',
          decimals: null,
          priceUsd,
          change24h,
          marketCapUsd: null,
          volume24hUsd,
          liquidityUsd,
          topPoolAddress: attr.address || null,
          lastUpdated: attr.pool_created_at || retrievedAt,
        };

        cards.push({
          id: `${applySafetyFilter ? 'emerging' : 'new'}:${mint}:${attr.address || cards.length}`,
          mint,
          coingeckoId: null,
          symbol: snap.symbol,
          name: snap.name,
          logoUrl: null,
          assetClass: 'crypto',
          chain: 'solana',
          priceUsd,
          change24h,
          volume24hUsd,
          marketCapUsd: null,
          liquidityUsd,
          listedAt: attr.pool_created_at || null,
          states: {
            dataAvailable: priceUsd !== null,
            tokenized: true,
            issuerVerified: null,
            solanaDeployed: true,
            jupiterTradable,
          },
          vetting: {
            qualified: applySafetyFilter,
            whyTrending: applySafetyFilter
              ? `Emerging pool with ${formatCompactUsd(liquidityUsd)} liquidity and renounced authorities.`
              : undefined,
            dataLimitation: applySafetyFilter
              ? null
              : 'Explicitly unvetted new pool — ranked by recency only. Run Autopsy before trading.',
            evidence: buildEvidenceMeta(
              'verified_fact',
              'CoinGecko Pro Onchain New Pools',
              'high',
              retrievedAt,
              applySafetyFilter
                ? 'Filtered new pool with >= $10k liquidity and renounced SPL authorities.'
                : 'Unvetted newly listed DEX pool; ranked by creation timestamp only.'
            ),
          },
          snapshot: snap,
        });
      }

      return cards.sort(
        (a, b) =>
          Date.parse(b.listedAt || '0') - Date.parse(a.listedAt || '0')
      );
    } catch {
      return [];
    }
  });
}

// ============================================================================
// FEED B: Solana-First Tokenized / RWA (Jupiter Verified + CoinGecko Pro RWA)
// ============================================================================

/**
 * Strictly filters Discover assets to those with a verified Solana mint
 * AND an executable Jupiter route (AMM or RFQ).
 */
export function filterSolanaTradableAssets(
  cards: DiscoverAssetCard[]
): DiscoverAssetCard[] {
  return cards.filter(
    (c) =>
      Boolean(c.mint) &&
      c.states.solanaDeployed === true &&
      c.states.jupiterTradable === true
  );
}

const SOLANA_RWA_SEED_MINTS: Array<{
  mint: string;
  symbol: string;
  name: string;
  assetClass: Exclude<DiscoverAssetClass, 'crypto'>;
  issuer: string;
  coingeckoId: string;
}> = [
  {
    mint: 'A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6',
    symbol: 'USDY',
    name: 'Ondo US Dollar Yield',
    assetClass: 'rwa',
    issuer: 'Ondo Finance',
    coingeckoId: 'ondo-us-dollar-yield',
  },
];

const JUPITER_RWA_QUERIES = [
  'xStock',
  'Ondo',
  'USDY',
  'Backed',
  'PreStocks',
  'Remora',
  'Gold',
];

function inferRwaIssuerFromName(
  name: string,
  tags: string[]
): { issuer: string | null; verified: boolean } {
  const hay = `${name} ${tags.join(' ')}`.toLowerCase();
  if (hay.includes('ondo')) return { issuer: 'Ondo Finance', verified: true };
  if (hay.includes('xstock') || hay.includes('backed')) {
    return { issuer: 'Backed Finance (xStocks)', verified: true };
  }
  if (hay.includes('prestock')) return { issuer: 'PreStocks', verified: true };
  if (hay.includes('remora')) return { issuer: 'Remora Markets', verified: true };
  if (hay.includes('dinari') || hay.includes('dshare')) {
    return { issuer: 'Dinari dShares', verified: true };
  }
  if (hay.includes('paxos') || hay.includes('paxg')) {
    return { issuer: 'Paxos Trust', verified: true };
  }
  if (hay.includes('tether') || hay.includes('xaut')) {
    return { issuer: 'Tether Gold', verified: true };
  }
  return { issuer: null, verified: false };
}

async function fetchRwaIssuersMap(): Promise<Map<string, RawRwaIssuerItem>> {
  return getOrSetCoinGeckoCache(
    'cg:discover:rwa_issuers_v1',
    COINGECKO_META_TTL_MS * 6,
    async () => {
      try {
        const res = await fetchCoinGecko<RawRwaIssuerItem[] | { data?: RawRwaIssuerItem[] }>(
          '/rwas/issuers/list'
        );
        const list = Array.isArray(res) ? res : res?.data || [];
        const map = new Map<string, RawRwaIssuerItem>();
        for (const item of list) {
          if (item.id) map.set(item.id, item);
        }
        return map;
      } catch {
        return new Map<string, RawRwaIssuerItem>();
      }
    }
  );
}

async function fetchFeedBRwaCatalogue(): Promise<DiscoverAssetCard[]> {
  const retrievedAt = new Date().toISOString();
  return getOrSetCoinGeckoCache(
    'cg:discover:feedB:solana_rwa_v6',
    COINGECKO_META_TTL_MS,
    async () => {
      // 1. Solana-first discovery: Jupiter Tokens v2 + CoinGecko RWA endpoints in parallel
      const [jupGroups, issuersMap, marketsRes, listRes] = await Promise.all([
        Promise.all(
          JUPITER_RWA_QUERIES.map((q) =>
            searchVerifiedJupiterTokens(q).catch(() => [])
          )
        ),
        fetchRwaIssuersMap(),
        fetchCoinGecko<RawRwaMarketItem[] | { data?: RawRwaMarketItem[] }>(
          '/rwas/markets?vs_currency=usd&per_page=100&page=1'
        ).catch(() => null),
        fetchCoinGecko<RawRwaListItem[] | { data?: RawRwaListItem[] }>(
          '/rwas/list'
        ).catch(() => null),
      ]);

      const markets = Array.isArray(marketsRes)
        ? marketsRes
        : marketsRes?.data || [];
      const list = Array.isArray(listRes) ? listRes : listRes?.data || [];

      // Index CoinGecko RWA records by Solana mint, coingeckoId, and normalized symbol
      const rwaByMint = new Map<string, RawRwaMarketItem>();
      const rwaBySymbol = new Map<string, RawRwaMarketItem>();
      const listMap = new Map<string, RawRwaListItem>();

      for (const l of list) {
        if (l.id) listMap.set(l.id, l);
        const solMint = l.platforms?.solana;
        if (solMint && isValidSolanaAddress(solMint)) {
          rwaByMint.set(solMint, {
            id: l.id,
            rwa_id: l.id,
            coingecko_id: l.coingecko_id,
            name: l.name,
            symbol: l.symbol,
            asset_class: l.asset_class,
            category: l.category,
            issuer_id: l.issuer_id,
            issuer_name: l.issuer_name,
            platforms: l.platforms,
          });
        }
      }

      for (const m of markets) {
        const solMint = m.platforms?.solana || m.contracts?.solana;
        if (solMint && isValidSolanaAddress(solMint)) {
          rwaByMint.set(solMint, m);
        }
        if (m.symbol) {
          rwaBySymbol.set(m.symbol.toUpperCase(), m);
        }
      }

      // Collect unique Solana mint candidates from Jupiter Tokens v2 + Solana-deployed CoinGecko RWAs + seed
      const candidatesByMint = new Map<
        string,
        {
          mint: string;
          jup?: JupiterVerifiedToken;
          rwa?: RawRwaMarketItem;
          seed?: (typeof SOLANA_RWA_SEED_MINTS)[number];
        }
      >();

      for (const seed of SOLANA_RWA_SEED_MINTS) {
        candidatesByMint.set(seed.mint, { mint: seed.mint, seed });
      }

      for (const group of jupGroups) {
        for (const jt of group) {
          if (!isValidSolanaAddress(jt.mint)) continue;
          const existing = candidatesByMint.get(jt.mint) || { mint: jt.mint };
          existing.jup = jt;
          candidatesByMint.set(jt.mint, existing);
        }
      }

      for (const [mint, rwaItem] of rwaByMint.entries()) {
        const existing = candidatesByMint.get(mint) || { mint };
        existing.rwa = rwaItem;
        candidatesByMint.set(mint, existing);
      }

      const candidates = Array.from(candidatesByMint.values()).slice(0, 60);
      const batchedPrices = await getUsdPricesByMints(
        candidates.map((c) => c.mint)
      ).catch(
        () => ({} as Record<string, { priceUsd: number | null; change24h: number | null }>)
      );

      // Evaluate in bounded batches to avoid bursting Jupiter rate limits
      const evaluated: Array<DiscoverAssetCard | null> = [];
      const BATCH_SIZE = 12;
      for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
        const batch = candidates.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (cand): Promise<DiscoverAssetCard | null> => {
          const decimals = cand.jup?.decimals ?? 6;
          const hasVerifiedJupPrice =
            Boolean(cand.jup) &&
            typeof cand.jup?.usdPrice === 'number' &&
            cand.jup.usdPrice > 0;
          const hasMetadata = Boolean(
            cand.jup?.name || cand.rwa?.name || cand.seed?.name
          );

          const [route, cgSnap] = await Promise.all([
            hasVerifiedJupPrice
              ? Promise.resolve({ tradable: true, impliedPriceUsd: cand.jup!.usdPrice! })
              : checkJupiterRouteWithPrice(cand.mint, decimals),
            hasMetadata
              ? Promise.resolve(null)
              : getSolanaTokenByMint(cand.mint).catch(() => null),
          ]);

          // Strict requirement: must have a live Jupiter route or verified Jupiter Tokens v2 price
          if (!route.tradable) return null;

          const baseSymbol = (
            cgSnap?.symbol ||
            cand.jup?.symbol ||
            cand.rwa?.symbol ||
            cand.seed?.symbol ||
            cand.mint.slice(0, 4)
          ).toUpperCase();

          // Match back to CoinGecko RWA market record by mint or stripped symbol (e.g. NVDAx / NVDAon -> NVDA)
          const rwaMatch =
            cand.rwa ||
            rwaBySymbol.get(baseSymbol) ||
            rwaBySymbol.get(baseSymbol.replace(/(?:X|ON)$/, ''));

          const rwaId = rwaMatch?.rwa_id || rwaMatch?.id || null;
          const listMeta = rwaId ? listMap.get(rwaId) : undefined;
          const issuerId = rwaMatch?.issuer_id || listMeta?.issuer_id;
          const issuerObj = issuerId ? issuersMap.get(issuerId) : undefined;

          const name =
            sanitizeTokenLabel(
              rwaMatch?.name ||
                cgSnap?.name ||
                cand.jup?.name ||
                cand.seed?.name ||
                baseSymbol,
              48
            ) || baseSymbol;

          const assetClass =
            cand.seed?.assetClass ||
            classifyRwaAssetClass(
              rwaMatch?.asset_class || listMeta?.asset_class,
              rwaMatch?.category || listMeta?.category,
              name,
              baseSymbol,
              cand.jup?.tags
            );

          const inferred = inferRwaIssuerFromName(
            name,
            cand.jup?.tags || []
          );
          const issuerName =
            rwaMatch?.issuer_name ||
            issuerObj?.name ||
            listMeta?.issuer_name ||
            cand.seed?.issuer ||
            inferred.issuer;
          const issuerVerified = Boolean(
            rwaMatch?.issuer_verified ||
              issuerObj?.verified ||
              issuerObj?.is_verified ||
              issuerName ||
              inferred.verified
          );

          // Price resolution: CoinGecko snapshot -> batched CoinGecko price -> CoinGecko RWA market -> Jupiter token price -> Jupiter quote implied price
          const batchedPrice = batchedPrices[cand.mint];
          const rwaPrice = numOrNull(
            rwaMatch?.price_usd ?? rwaMatch?.current_price
          );
          const priceUsd =
            cgSnap?.priceUsd ??
            batchedPrice?.priceUsd ??
            rwaPrice ??
            cand.jup?.usdPrice ??
            route.impliedPriceUsd ??
            null;

          const change24h =
            cgSnap?.change24h ??
            batchedPrice?.change24h ??
            numOrNull(rwaMatch?.price_change_percentage_24h);
          const volume24hUsd =
            cgSnap?.volume24hUsd ??
            numOrNull(rwaMatch?.volume_24h_usd ?? rwaMatch?.total_volume);
          const marketCapUsd =
            cgSnap?.marketCapUsd ??
            numOrNull(rwaMatch?.market_cap_usd ?? rwaMatch?.market_cap);
          const liquidityUsd = cgSnap?.liquidityUsd ?? null;
          const logoUrl = sanitizeImageUrl(
            cgSnap?.logoUrl || rwaMatch?.image || cand.jup?.logoUrl || null
          );
          const cgId =
            cgSnap?.coingeckoId ||
            rwaMatch?.coingecko_id ||
            listMeta?.coingecko_id ||
            cand.seed?.coingeckoId ||
            null;

          const snapshot: TokenSnapshot = {
            mint: cand.mint,
            symbol: sanitizeTokenLabel(baseSymbol, 16) || baseSymbol,
            name,
            logoUrl,
            coingeckoId: cgId,
            network: 'solana',
            decimals,
            priceUsd,
            change24h,
            marketCapUsd,
            volume24hUsd,
            liquidityUsd,
            gtScore: cgSnap?.gtScore ?? null,
            gtVerified: cgSnap?.gtVerified ?? null,
            lastUpdated: cgSnap?.lastUpdated || retrievedAt,
          };

          return {
            id: `solana-rwa:${cand.mint}`,
            mint: cand.mint,
            coingeckoId: cgId,
            rwaId,
            symbol: snapshot.symbol,
            name,
            logoUrl,
            assetClass,
            chain: 'solana',
            priceUsd,
            change24h,
            volume24hUsd,
            marketCapUsd,
            liquidityUsd,
            states: {
              dataAvailable: priceUsd !== null,
              tokenized: true,
              issuerVerified,
              solanaDeployed: true,
              jupiterTradable: true,
            },
            vetting: {
              qualified: issuerVerified || Boolean(cgSnap?.gtVerified),
              riskTier: issuerVerified ? 'Healthy' : 'Watch',
              whyTrending: issuerName
                ? `Solana-tradable via Jupiter · Issuer: ${issuerName}.`
                : 'Verified Solana tokenized asset with live Jupiter route.',
              issuer: issuerName,
              venueOrStructure: rwaMatch?.structure || 'Solana SPL + Jupiter Route (AMM/RFQ)',
              backingNote: rwaMatch?.backing || null,
              dataLimitation: RWA_COVERAGE_LIMITATION,
              evidence: buildEvidenceMeta(
                priceUsd !== null ? 'verified_fact' : 'unavailable',
                cgSnap?.priceUsd !== null && cgSnap?.priceUsd !== undefined
                  ? 'CoinGecko Pro + Jupiter Swap v2'
                  : 'Jupiter Swap v2 + CoinGecko RWA',
                priceUsd !== null ? 'high' : 'medium',
                retrievedAt,
                RWA_COVERAGE_LIMITATION
              ),
            },
            snapshot,
          };
          })
        );
        evaluated.push(...batchResults);
      }

      return filterSolanaTradableAssets(
        evaluated.filter((c): c is DiscoverAssetCard => c !== null)
      );
    }
  );
}

// ============================================================================
// Unified Catalogue, Collections, Search & Ranking
// ============================================================================

function matchesTab(card: DiscoverAssetCard, tab: DiscoverTab): boolean {
  if (tab === 'all' || tab === 'trending') return true;
  return card.assetClass === tab;
}

function applyCollectionFilter(
  items: DiscoverAssetCard[],
  collection: DiscoverCollection
): DiscoverAssetCard[] {
  switch (collection) {
    case 'most_traded':
      return items
        .slice()
        .sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
    case 'deep_liquidity':
      return items
        .slice()
        .sort(
          (a, b) =>
            (b.liquidityUsd ?? b.marketCapUsd ?? 0) -
            (a.liquidityUsd ?? a.marketCapUsd ?? 0)
        );
    case 'new_arrivals':
      return items
        .filter((i) => Boolean(i.listedAt))
        .sort(
          (a, b) =>
            Date.parse(b.listedAt || '0') - Date.parse(a.listedAt || '0')
        );
    case 'emerging_crypto':
      return items.filter(
        (i) => i.assetClass === 'crypto' && i.vetting.qualified
      );
    case 'stock_spotlight':
      return items.filter(
        (i) => i.assetClass === 'stocks' || i.assetClass === 'etfs'
      );
    case 'commodity_watch':
      return items.filter((i) => i.assetClass === 'commodities');
    case 'all':
    default:
      return items;
  }
}

export async function getDiscoverCatalogue(params: {
  tab: DiscoverTab;
  mode: DiscoverRankingMode;
  collection?: DiscoverCollection;
  q?: string;
}): Promise<{
  items: DiscoverAssetCard[];
  effectiveMode: DiscoverRankingMode;
  collection: DiscoverCollection;
  coverageNote: string;
  generatedAt: string;
}> {
  const { tab, mode, collection = 'all', q = '' } = params;
  const effectiveMode: DiscoverRankingMode =
    tab === 'trending' ? 'trending' : mode;
  const generatedAt = new Date().toISOString();
  const cleanQuery = q.trim();

  // If collection requires new pools specifically
  if (collection === 'emerging_crypto') {
    const emerging = await fetchFeedANewPools(true);
    return {
      items: emerging.filter((c) => matchesTab(c, tab)),
      effectiveMode,
      collection,
      coverageNote: RWA_COVERAGE_LIMITATION,
      generatedAt,
    };
  }

  const wantsCrypto = tab === 'all' || tab === 'crypto' || tab === 'trending';
  const wantsRwa =
    tab === 'all' ||
    tab === 'trending' ||
    tab === 'stocks' ||
    tab === 'etfs' ||
    tab === 'commodities' ||
    tab === 'rwa';

  let cryptoItems: DiscoverAssetCard[] = [];
  if (wantsCrypto) {
    if (effectiveMode === 'trending') {
      cryptoItems = await fetchFeedACryptoTrending();
    } else if (effectiveMode === 'movers') {
      cryptoItems = await fetchFeedACryptoMovers();
    } else {
      cryptoItems = await fetchFeedANewPools(false);
    }
  }

  let rwaItems: DiscoverAssetCard[] = [];
  if (wantsRwa && effectiveMode !== 'new') {
    rwaItems = await fetchFeedBRwaCatalogue();
    if (effectiveMode === 'movers') {
      rwaItems = rwaItems
        .slice()
        .sort(
          (a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0)
        )
        .map((item) => ({
          ...item,
          vetting: {
            ...item.vetting,
            qualified: false,
            dataLimitation: `Unfiltered market mover view. ${RWA_COVERAGE_LIMITATION}`,
          },
        }));
    }
  }

  let combined = [...cryptoItems, ...rwaItems].filter((c) => matchesTab(c, tab));

  // Unified search across all asset classes + Solana CA/symbol fallback
  if (cleanQuery) {
    const qLower = cleanQuery.toLowerCase();
    const localMatches = combined.filter(
      (c) =>
        c.symbol.toLowerCase().includes(qLower) ||
        c.name.toLowerCase().includes(qLower) ||
        (c.mint && c.mint.toLowerCase() === qLower) ||
        (c.vetting.issuer && c.vetting.issuer.toLowerCase().includes(qLower))
    );

    if (localMatches.length > 0) {
      combined = localMatches;
    } else if (wantsCrypto) {
      const liveSearch = await searchSolanaTokens(cleanQuery).catch(() => []);
      combined = await Promise.all(
        liveSearch.slice(0, 8).map(async (t): Promise<DiscoverAssetCard> => {
          const jupiterTradable = await checkJupiterRouteAvailability(t.mint);
          return {
            id: `search:${t.mint}`,
            mint: t.mint,
            coingeckoId: t.coingeckoId,
            symbol: t.symbol,
            name: t.name,
            logoUrl: t.logoUrl,
            assetClass: 'crypto',
            chain: 'solana',
            priceUsd: t.priceUsd,
            change24h: t.change24h,
            volume24hUsd: t.volume24hUsd,
            marketCapUsd: t.marketCapUsd,
            liquidityUsd: t.liquidityUsd,
            states: {
              dataAvailable: t.priceUsd !== null,
              tokenized: true,
              issuerVerified: null,
              solanaDeployed: true,
              jupiterTradable,
            },
            vetting: {
              qualified: false,
              dataLimitation: 'Search result — run Autopsy to inspect full risk signals.',
              evidence: buildEvidenceMeta(
                'verified_fact',
                'CoinGecko Pro Search',
                'high',
                generatedAt
              ),
            },
            snapshot: t,
          };
        })
      );
    } else {
      combined = [];
    }
  }

  combined = applyCollectionFilter(combined, collection);

  return {
    items: combined,
    effectiveMode,
    collection,
    coverageNote: RWA_COVERAGE_LIMITATION,
    generatedAt,
  };
}
