import {
  COINGECKO_LIVE_TTL_MS,
  COINGECKO_META_TTL_MS,
  fetchCoinGecko,
  getCoinGeckoConfig,
  getOrSetCoinGeckoCache,
} from '@/lib/coingecko-cache';
import { formatCompactUsd, formatPctChange } from '@/lib/format';
import {
  buildEvidenceMeta,
  inferredPattern,
  unavailableEvidence,
  verifiedFact,
} from '@/lib/intelligence/evidence';
import { computeRulesBasedRiskAssessment } from '@/lib/intelligence/risk-score';
import { sanitizeTokenLabel } from '@/lib/security/sanitize';
import {
  getSolanaTokenByMint,
  getTokenMarketChart,
  getTokenOhlc,
} from '@/services/coingecko';
import { getMintSecurityAuthorities } from '@/services/solana';
import type {
  AutopsyTimelineEvent,
  EvidencedValue,
  HolderChartPoint,
  MintSecurityInfo,
  PoolSummary,
  TokenAutopsyReport,
  TokenHolderItem,
  TokenSnapshot,
  TokenTradeItem,
  TopTraderItem,
} from '@/types';

function numOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

interface RawOnchainPoolsRes {
  data?: Array<{
    id?: string;
    attributes?: {
      address?: string;
      name?: string;
      reserve_in_usd?: string | number | null;
      volume_usd?: { h24?: string | number | null } | null;
      price_change_percentage?: { h24?: string | number | null } | null;
      transactions?: {
        h24?: {
          buys?: number | null;
          sells?: number | null;
        } | null;
      } | null;
      pool_created_at?: string | null;
    };
    relationships?: {
      dex?: { data?: { id?: string } };
    };
  }>;
}

interface RawTopHoldersRes {
  data?: {
    attributes?: {
      holders?: Array<{
        address?: string;
        amount?: string | number | null;
        percentage?: string | number | null;
        label?: string | null;
        tag?: string | null;
      }>;
    };
  } | Array<{
    id?: string;
    attributes?: {
      address?: string;
      amount?: string | number | null;
      percentage?: string | number | null;
      label?: string | null;
      tag?: string | null;
    };
  }>;
}

interface RawHoldersChartRes {
  data?: {
    attributes?: {
      holders?: Array<[number, number] | { timestamp?: number; count?: number; holders?: number }>;
      holders_list?: Array<[number, number]>;
    };
  };
}

interface RawTopTradersRes {
  data?: {
    attributes?: {
      traders?: Array<{
        address?: string;
        label?: string | null;
        bought_usd?: string | number | null;
        sold_usd?: string | number | null;
        pnl_usd?: string | number | null;
        trades_count?: number | null;
      }>;
    };
  } | Array<{
    attributes?: {
      address?: string;
      label?: string | null;
      bought_usd?: string | number | null;
      sold_usd?: string | number | null;
      pnl_usd?: string | number | null;
      trades_count?: number | null;
    };
  }>;
}

interface RawTradesRes {
  data?: Array<{
    id?: string;
    attributes?: {
      tx_hash?: string | null;
      block_timestamp?: string | null;
      kind?: string | null;
      volume_in_usd?: string | number | null;
      price_to_in_usd?: string | number | null;
      price_from_in_usd?: string | number | null;
      from_token_amount?: string | number | null;
      to_token_amount?: string | number | null;
      tx_from_address?: string | null;
      pool_address?: string | null;
    };
  }>;
}

interface RawTokenInfoExtraRes {
  data?: {
    attributes?: {
      holders?: {
        count?: number | null;
        distribution_percentage?: {
          top_10?: string | number | null;
        } | null;
      } | null;
      gt_score_details?: {
        pool?: number | null;
        transaction?: number | null;
        creation?: number | null;
        info?: number | null;
        holders?: number | null;
      } | null;
    };
  };
}

async function fetchTokenPools(mint: string): Promise<EvidencedValue<PoolSummary[]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await getOrSetCoinGeckoCache(
      `cg:research:pools:${mint}`,
      COINGECKO_LIVE_TTL_MS,
      () =>
        fetchCoinGecko<RawOnchainPoolsRes>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=1`
        )
    );

    const pools: PoolSummary[] = (res.data || [])
      .map((p) => {
        const attr = p.attributes || {};
        const address = attr.address || (p.id ? p.id.replace(/^solana_/, '') : '');
        if (!address) return null;
        return {
          address,
          name: sanitizeTokenLabel(attr.name || 'Pool', 48) || 'DEX Pool',
          dex: sanitizeTokenLabel(p.relationships?.dex?.data?.id || 'solana-dex', 24) || 'DEX',
          reserveUsd: numOrNull(attr.reserve_in_usd),
          volume24hUsd: numOrNull(attr.volume_usd?.h24),
          priceChange24h: numOrNull(attr.price_change_percentage?.h24),
          buys24h: numOrNull(attr.transactions?.h24?.buys),
          sells24h: numOrNull(attr.transactions?.h24?.sells),
          createdAt: attr.pool_created_at || null,
        };
      })
      .filter((p): p is PoolSummary => p !== null)
      .slice(0, 8);

    if (pools.length === 0) {
      return unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'No active DEX pools returned for this mint.',
        retrievedAt
      );
    }

    return verifiedFact(pools, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Pool breakdown endpoint unavailable or rate-limited.',
      retrievedAt
    );
  }
}

async function fetchTopHolders(mint: string): Promise<EvidencedValue<TokenHolderItem[]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await getOrSetCoinGeckoCache(
      `cg:research:top_holders:${mint}`,
      COINGECKO_META_TTL_MS,
      () =>
        fetchCoinGecko<RawTopHoldersRes>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders`
        )
    );

    const rawList = Array.isArray(res.data)
      ? res.data.map((item) => item.attributes || {})
      : res.data?.attributes?.holders || [];

    const items: TokenHolderItem[] = rawList
      .filter((h) => Boolean(h.address))
      .slice(0, 15)
      .map((h, idx) => ({
        rank: idx + 1,
        address: String(h.address),
        percentage: numOrNull(h.percentage),
        amount: numOrNull(h.amount),
        label: h.label || h.tag || null,
        evidence: buildEvidenceMeta(
          'verified_fact',
          'CoinGecko Pro Onchain API',
          'high',
          retrievedAt,
          h.label || h.tag ? undefined : 'Wallet owner/entity label not provided by CoinGecko.'
        ),
      }));

    if (items.length === 0) {
      return unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'Top holder list not returned for this token.',
        retrievedAt
      );
    }

    return verifiedFact(items, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Top holders endpoint requires CoinGecko Pro or is unavailable for this mint.',
      retrievedAt
    );
  }
}

async function fetchHoldersChart(mint: string): Promise<EvidencedValue<HolderChartPoint[]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await getOrSetCoinGeckoCache(
      `cg:research:holders_chart:${mint}`,
      COINGECKO_META_TTL_MS,
      () =>
        fetchCoinGecko<RawHoldersChartRes>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/holders_chart?days=7`
        )
    );

    const rawPoints =
      res.data?.attributes?.holders || res.data?.attributes?.holders_list || [];
    const points: HolderChartPoint[] = rawPoints
      .map((pt) => {
        if (Array.isArray(pt) && pt.length >= 2) {
          const ts = Number(pt[0]);
          const count = Number(pt[1]);
          if (Number.isFinite(ts) && Number.isFinite(count)) {
            return { timestamp: ts < 1e12 ? ts * 1000 : ts, count };
          }
        } else if (pt && typeof pt === 'object' && !Array.isArray(pt)) {
          const ts = Number(pt.timestamp);
          const count = Number(pt.count ?? pt.holders);
          if (Number.isFinite(ts) && Number.isFinite(count)) {
            return { timestamp: ts < 1e12 ? ts * 1000 : ts, count };
          }
        }
        return null;
      })
      .filter((p): p is HolderChartPoint => p !== null);

    if (points.length === 0) {
      return unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'Historical holder count series unavailable for this mint.',
        retrievedAt
      );
    }

    return verifiedFact(points, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Holders chart unavailable for this token.',
      retrievedAt
    );
  }
}

async function fetchTopTraders(mint: string): Promise<EvidencedValue<TopTraderItem[]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await getOrSetCoinGeckoCache(
      `cg:research:top_traders:${mint}`,
      COINGECKO_META_TTL_MS,
      () =>
        fetchCoinGecko<RawTopTradersRes>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_traders`
        )
    );

    const rawList = Array.isArray(res.data)
      ? res.data.map((t) => t.attributes || {})
      : res.data?.attributes?.traders || [];

    const traders: TopTraderItem[] = rawList
      .filter((t) => Boolean(t.address))
      .slice(0, 10)
      .map((t) => ({
        address: String(t.address),
        label: t.label || null,
        boughtUsd: numOrNull(t.bought_usd),
        soldUsd: numOrNull(t.sold_usd),
        pnlUsd: numOrNull(t.pnl_usd),
        tradesCount: numOrNull(t.trades_count),
        evidence: buildEvidenceMeta(
          'verified_fact',
          'CoinGecko Pro Onchain API',
          'high',
          retrievedAt,
          t.label ? undefined : 'Trader entity label not provided by CoinGecko.'
        ),
      }));

    if (traders.length === 0) {
      return unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'Top trader breakdown unavailable for this mint.',
        retrievedAt
      );
    }

    return verifiedFact(traders, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Top traders endpoint unavailable for this mint.',
      retrievedAt
    );
  }
}

async function fetchRecentTrades(
  mint: string,
  topPoolAddress: string | null
): Promise<EvidencedValue<TokenTradeItem[]>> {
  const retrievedAt = new Date().toISOString();
  try {
    const path = topPoolAddress
      ? `/onchain/networks/solana/pools/${encodeURIComponent(topPoolAddress)}/trades`
      : `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/trades`;

    const res = await getOrSetCoinGeckoCache(
      `cg:research:trades:${mint}:${topPoolAddress || 'token'}`,
      20_000,
      () => fetchCoinGecko<RawTradesRes>(path)
    );

    const trades: TokenTradeItem[] = (res.data || []).slice(0, 20).map((t) => {
      const a = t.attributes || {};
      const kindRaw = (a.kind || '').toLowerCase();
      const kind: TokenTradeItem['kind'] =
        kindRaw === 'buy' ? 'buy' : kindRaw === 'sell' ? 'sell' : 'unknown';
      return {
        txHash: a.tx_hash || null,
        timestamp: a.block_timestamp || retrievedAt,
        kind,
        volumeUsd: numOrNull(a.volume_in_usd),
        priceUsd: numOrNull(a.price_to_in_usd) ?? numOrNull(a.price_from_in_usd),
        tokenAmount: numOrNull(a.to_token_amount) ?? numOrNull(a.from_token_amount),
        makerAddress: a.tx_from_address || null,
        poolAddress: a.pool_address || topPoolAddress || null,
      };
    });

    if (trades.length === 0) {
      return unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'No recent DEX trades returned.',
        retrievedAt
      );
    }

    return verifiedFact(trades, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Recent trades unavailable for this mint.',
      retrievedAt
    );
  }
}

async function fetchHoldersCount(mint: string): Promise<EvidencedValue<number>> {
  const retrievedAt = new Date().toISOString();
  try {
    const res = await getOrSetCoinGeckoCache(
      `cg:research:info_extra:${mint}`,
      COINGECKO_META_TTL_MS,
      () =>
        fetchCoinGecko<RawTokenInfoExtraRes>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`
        )
    );
    const count = numOrNull(res.data?.attributes?.holders?.count);
    if (count !== null) {
      return verifiedFact(count, 'CoinGecko Pro Onchain API', retrievedAt, 'high');
    }
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Holder count not reported for this mint.',
      retrievedAt
    );
  } catch {
    return unavailableEvidence(
      'CoinGecko Pro Onchain API',
      'Token info holder count unavailable.',
      retrievedAt
    );
  }
}

function buildAutopsyTimeline(params: {
  snapshot: TokenSnapshot;
  pools: EvidencedValue<PoolSummary[]>;
  holdersChart: EvidencedValue<HolderChartPoint[]>;
  security: MintSecurityInfo;
  retrievedAt: string;
}): AutopsyTimelineEvent[] {
  const events: AutopsyTimelineEvent[] = [];
  const { snapshot, pools, holdersChart, security, retrievedAt } = params;

  // Pool creation
  const oldestPool = pools.value
    ?.filter((p) => Boolean(p.createdAt))
    .sort((a, b) => Date.parse(a.createdAt!) - Date.parse(b.createdAt!))[0];
  if (oldestPool?.createdAt) {
    events.push({
      id: 'pool_created',
      timestamp: oldestPool.createdAt,
      title: `Primary DEX pool deployed (${oldestPool.dex})`,
      description: `Earliest tracked pool ${oldestPool.name} initialized with ${formatCompactUsd(oldestPool.reserveUsd)} current reserve.`,
      category: 'launch',
      severity: 'info',
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', retrievedAt),
    });
  }

  // Launchpad graduation
  if (snapshot.launchpadDetails?.completedAt) {
    events.push({
      id: 'launchpad_graduated',
      timestamp: snapshot.launchpadDetails.completedAt,
      title: 'Graduated from launchpad bonding curve',
      description: snapshot.launchpadDetails.migratedDestinationPoolAddress
        ? `Migrated liquidity to DEX pool ${snapshot.launchpadDetails.migratedDestinationPoolAddress.slice(0, 6)}…`
        : 'Completed bonding curve graduation.',
      category: 'launch',
      severity: 'positive',
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', retrievedAt),
    });
  } else if (snapshot.isBondingCurve) {
    events.push({
      id: 'bonding_curve_active',
      timestamp: retrievedAt,
      title: 'Active on launchpad bonding curve',
      description:
        typeof snapshot.launchpadDetails?.graduationPercentage === 'number'
          ? `Currently ${Math.round(snapshot.launchpadDetails.graduationPercentage)}% bonded; not yet migrated to full DEX liquidity.`
          : 'Token is still on an ungraduated bonding curve.',
      category: 'launch',
      severity: 'warning',
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', retrievedAt),
    });
  }

  // Holder count delta
  if (holdersChart.value && holdersChart.value.length >= 2) {
    const first = holdersChart.value[0];
    const last = holdersChart.value[holdersChart.value.length - 1];
    const delta = last.count - first.count;
    const pct = first.count > 0 ? (delta / first.count) * 100 : 0;
    events.push({
      id: 'holders_delta',
      timestamp: new Date(last.timestamp).toISOString(),
      title: `Holder count ${delta >= 0 ? 'expanded' : 'contracted'} (${delta >= 0 ? '+' : ''}${delta.toLocaleString()})`,
      description: `Tracked holders moved from ${first.count.toLocaleString()} to ${last.count.toLocaleString()} (${formatPctChange(pct)}) over the 7d window.`,
      category: 'holders',
      severity: delta >= 0 ? 'positive' : 'warning',
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', retrievedAt),
    });
  }

  // 24h Price & Volume move
  if (snapshot.change24h !== null || snapshot.volume24hUsd !== null) {
    const chg = snapshot.change24h ?? 0;
    events.push({
      id: 'price_volume_24h',
      timestamp: snapshot.lastUpdated || retrievedAt,
      title: `24h Market Move: ${formatPctChange(snapshot.change24h)}`,
      description: `24h trading volume recorded at ${formatCompactUsd(snapshot.volume24hUsd)} against ${formatCompactUsd(snapshot.liquidityUsd)} DEX liquidity.`,
      category: 'price',
      severity: Math.abs(chg) >= 25 ? (chg > 0 ? 'positive' : 'critical') : 'info',
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', retrievedAt),
    });
  }

  // Inferred liquidity-to-mcap ratio check
  if (snapshot.liquidityUsd && snapshot.marketCapUsd && snapshot.marketCapUsd > 0) {
    const ratio = (snapshot.liquidityUsd / snapshot.marketCapUsd) * 100;
    events.push({
      id: 'liq_mcap_ratio',
      timestamp: retrievedAt,
      title: `Liquidity-to-MCap ratio is ${ratio.toFixed(1)}%`,
      description:
        ratio < 2
          ? 'Thin liquidity relative to market cap suggests elevated price impact on larger orders.'
          : 'Liquidity depth is proportionate to current market capitalization.',
      category: 'liquidity',
      severity: ratio < 2 ? 'warning' : 'info',
      evidence: buildEvidenceMeta(
        'inferred_pattern',
        'Rita Rules Engine',
        'medium',
        retrievedAt,
        'Derived from CoinGecko liquidity_usd / market_cap_usd.'
      ),
    });
  }

  // Mint/Freeze authority event
  if (security.isMintAccount) {
    events.push({
      id: 'authority_state',
      timestamp: retrievedAt,
      title:
        security.mintAuthority || security.freezeAuthority
          ? 'Active SPL token authorities detected'
          : 'Mint & Freeze authorities renounced',
      description:
        security.mintAuthority || security.freezeAuthority
          ? `Mint authority: ${security.mintAuthority ? 'Active' : 'Disabled'} · Freeze authority: ${security.freezeAuthority ? 'Active' : 'Disabled'}.`
          : 'Neither mint nor freeze authority is active on-chain.',
      category: 'security',
      severity: security.mintAuthority ? 'critical' : security.freezeAuthority ? 'warning' : 'positive',
      evidence: security.evidence,
    });
  }

  return events;
}

/**
 * Generates a full Rita Intelligence Autopsy report for a Solana token mint,
 * routing every data point through the Evidence Layer and Rules-Based Risk Engine.
 */
export async function getTokenAutopsyReport(
  mint: string,
  fallbackSnapshot?: TokenSnapshot | null
): Promise<TokenAutopsyReport | null> {
  const retrievedAt = new Date().toISOString();

  const [
    fetchedSnapshot,
    chart24hData,
    ohlcv,
    pools,
    topHolders,
    holdersChart,
    topTraders,
    holdersCount,
    rpcAuth,
  ] = await Promise.all([
    getSolanaTokenByMint(mint).catch(() => null),
    getTokenMarketChart(mint, '1').catch(() => ({
      mint,
      days: '1' as const,
      points: [],
      lastUpdated: retrievedAt,
    })),
    getTokenOhlc(mint).catch(() => []),
    fetchTokenPools(mint),
    fetchTopHolders(mint),
    fetchHoldersChart(mint),
    fetchTopTraders(mint),
    fetchHoldersCount(mint),
    getMintSecurityAuthorities(mint),
  ]);

  const snapshot = fetchedSnapshot || fallbackSnapshot || null;
  if (!snapshot && !rpcAuth.isMint) {
    return null;
  }

  const effectiveSnapshot: TokenSnapshot = snapshot || {
    mint,
    symbol: mint.slice(0, 4).toUpperCase(),
    name: 'Solana Token',
    logoUrl: null,
    coingeckoId: null,
    network: 'solana',
    decimals: rpcAuth.decimals,
    priceUsd: null,
    change24h: null,
    marketCapUsd: null,
    volume24hUsd: null,
    liquidityUsd: null,
    lastUpdated: retrievedAt,
  };

  const topPoolAddress =
    effectiveSnapshot.topPoolAddress || pools.value?.[0]?.address || null;
  const recentTrades = await fetchRecentTrades(mint, topPoolAddress);

  // Aggregate 24h buys/sells from pools
  let buys24h = 0;
  let sells24h = 0;
  let hasBuysSells = false;
  for (const pool of pools.value || []) {
    if (typeof pool.buys24h === 'number' && typeof pool.sells24h === 'number') {
      buys24h += pool.buys24h;
      sells24h += pool.sells24h;
      hasBuysSells = true;
    }
  }

  const buySellPressure = hasBuysSells && buys24h + sells24h > 0
    ? verifiedFact(
        {
          buys24h,
          sells24h,
          buyRatioPct: Number(((buys24h / (buys24h + sells24h)) * 100).toFixed(1)),
        },
        'CoinGecko Pro Onchain API',
        retrievedAt,
        'high'
      )
    : unavailableEvidence<{ buys24h: number; sells24h: number; buyRatioPct: number }>(
        'CoinGecko Pro Onchain API',
        '24h pool buy/sell counts unavailable.',
        retrievedAt
      );

  const security: MintSecurityInfo = {
    isMintAccount: rpcAuth.isMint,
    mintAuthority: rpcAuth.mintAuthority,
    freezeAuthority: rpcAuth.freezeAuthority,
    supply: rpcAuth.supply,
    decimals: rpcAuth.decimals ?? effectiveSnapshot.decimals,
    gtScore: effectiveSnapshot.gtScore ?? null,
    gtVerified: effectiveSnapshot.gtVerified ?? null,
    isNsfw: effectiveSnapshot.isNsfw ?? null,
    honeypotSignal:
      rpcAuth.freezeAuthority || effectiveSnapshot.isNsfw
        ? 'elevated_risk'
        : rpcAuth.isMint
        ? 'none_detected'
        : 'unavailable',
    evidence: buildEvidenceMeta(
      rpcAuth.isMint ? 'verified_fact' : 'unavailable',
      rpcAuth.isMint ? 'Solana Mainnet RPC + CoinGecko Pro' : 'Solana Mainnet RPC',
      rpcAuth.isMint ? 'high' : 'low',
      retrievedAt,
      rpcAuth.isMint ? undefined : 'On-chain mint account could not be verified via RPC.'
    ),
  };

  const risk = computeRulesBasedRiskAssessment({
    snapshot: effectiveSnapshot,
    security,
    buys24h: hasBuysSells ? buys24h : null,
    sells24h: hasBuysSells ? sells24h : null,
    retrievedAt,
  });

  const autopsyTimeline = buildAutopsyTimeline({
    snapshot: effectiveSnapshot,
    pools,
    holdersChart,
    security,
    retrievedAt,
  });

  const capitalFlowSummary = hasBuysSells
    ? inferredPattern(
        `${buys24h.toLocaleString()} buys vs ${sells24h.toLocaleString()} sells across top ${pools.value?.length || 1} DEX pool(s) in 24h (${buySellPressure.value?.buyRatioPct}% buy ratio).`,
        'Rita Rules Engine (Pool Flow)',
        retrievedAt,
        'medium'
      )
    : unavailableEvidence<string>(
        'CoinGecko Pro Onchain API',
        'Insufficient pool transaction counts to summarize capital flow.',
        retrievedAt
      );

  const cfg = getCoinGeckoConfig();

  return {
    mint,
    chain: 'solana',
    snapshot: effectiveSnapshot,
    risk,
    overview: {
      chart24h: chart24hData?.points || [],
      ohlcv,
      holdersCount,
      launchpadStatus: effectiveSnapshot.launchpadDetails
        ? verifiedFact(
            effectiveSnapshot.launchpadDetails,
            'CoinGecko Pro Onchain API',
            retrievedAt,
            'high'
          )
        : unavailableEvidence(
            'CoinGecko Pro Onchain API',
            'No launchpad/bonding curve metadata reported for this token.',
            retrievedAt
          ),
      description: effectiveSnapshot.description
        ? verifiedFact(
            effectiveSnapshot.description,
            'CoinGecko Pro Onchain API',
            retrievedAt,
            'high'
          )
        : unavailableEvidence(
            'CoinGecko Pro Onchain API',
            'Token description not provided.',
            retrievedAt
          ),
    },
    autopsyTimeline,
    holders: {
      top10Pct:
        typeof effectiveSnapshot.top10HoldersPct === 'number'
          ? verifiedFact(
              effectiveSnapshot.top10HoldersPct,
              'CoinGecko Pro Onchain API',
              retrievedAt,
              'high'
            )
          : unavailableEvidence(
              'CoinGecko Pro Onchain API',
              'Top 10 holder concentration unavailable.',
              retrievedAt
            ),
      totalHolders: holdersCount,
      developerHoldingsPct: unavailableEvidence(
        'CoinGecko Pro Onchain API',
        'Verified developer wallet attribution is not provided by CoinGecko; Rita does not invent wallet owners.',
        retrievedAt
      ),
      topHolders,
      holdersChart,
    },
    liquidityAndFlow: {
      totalLiquidityUsd:
        effectiveSnapshot.liquidityUsd !== null
          ? verifiedFact(
              effectiveSnapshot.liquidityUsd,
              'CoinGecko Pro Onchain API',
              retrievedAt,
              'high'
            )
          : unavailableEvidence(
              'CoinGecko Pro Onchain API',
              'Liquidity USD unavailable.',
              retrievedAt
            ),
      volume24hUsd:
        effectiveSnapshot.volume24hUsd !== null
          ? verifiedFact(
              effectiveSnapshot.volume24hUsd,
              'CoinGecko Pro Onchain API',
              retrievedAt,
              'high'
            )
          : unavailableEvidence(
              'CoinGecko Pro Onchain API',
              '24h volume unavailable.',
              retrievedAt
            ),
      pools,
      topTraders,
      buySellPressure,
    },
    security,
    activity: {
      recentTrades,
      capitalFlowSummary,
    },
    generatedAt: retrievedAt,
    wsEligible: cfg.tier === 'pro' && Boolean(cfg.apiKey),
  };
}
