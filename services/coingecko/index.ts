import {
  COINGECKO_LIVE_TTL_MS,
  COINGECKO_META_TTL_MS,
  fetchCoinGecko,
  getOrSetCoinGeckoCache,
} from '@/lib/coingecko-cache';
import {
  CANONICAL_BY_SYMBOL,
  CANONICAL_SOLANA_TOKENS,
  NATIVE_SOL_MINT,
} from '@/lib/constants/tokens';
import { sanitizeImageUrl, sanitizeTokenLabel } from '@/lib/security/sanitize';
import { isValidSolanaAddress } from '@/lib/validation';
import type {
  LaunchpadDetails,
  MarketChartPoint,
  OhlcCandle,
  TokenChartData,
  TokenSnapshot,
} from '@/types';

function parseFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

function stripNetworkPrefix(id: string | null | undefined): string | null {
  if (!id || typeof id !== 'string') return null;
  const cleaned = id.startsWith('solana_') ? id.slice('solana_'.length) : id;
  return isValidSolanaAddress(cleaned) ? cleaned : null;
}

interface CoinGeckoCoinDetailResponse {
  id: string;
  symbol: string;
  name: string;
  image?: {
    large?: string;
    small?: string;
    thumb?: string;
  };
  platforms?: Record<string, string>;
  detail_platforms?: Record<
    string,
    {
      decimal_place?: number | null;
      contract_address?: string;
    }
  >;
  market_data?: {
    current_price?: { usd?: number | null };
    price_change_percentage_24h?: number | null;
    price_change_percentage_7d?: number | null;
    market_cap?: { usd?: number | null };
    fully_diluted_valuation?: { usd?: number | null };
    total_volume?: { usd?: number | null };
    total_value_locked?: { usd?: number | null } | null;
  };
  last_updated?: string;
}

interface OnchainTokenAttributes {
  address?: string;
  name?: string | null;
  symbol?: string | null;
  decimals?: number | null;
  image_url?: string | null;
  coingecko_coin_id?: string | null;
  price_usd?: string | number | null;
  fdv_usd?: string | number | null;
  market_cap_usd?: string | number | null;
  total_reserve_in_usd?: string | number | null;
  volume_usd?: { h24?: string | number | null } | null;
  price_change_percentage?: { h24?: string | number | null } | null;
  launchpad_details?: {
    graduation_percentage?: number | string | null;
    completed?: boolean | null;
    completed_at?: string | null;
    migrated_destination_pool_address?: string | null;
  } | null;
}

interface OnchainPoolIncluded {
  id?: string;
  type?: string;
  attributes?: {
    address?: string;
    price_change_percentage?: { h24?: string | number | null } | null;
    volume_usd?: { h24?: string | number | null } | null;
  };
}

interface OnchainTokenResponse {
  data?: {
    id?: string;
    attributes?: OnchainTokenAttributes;
    relationships?: {
      top_pools?: {
        data?: Array<{ id?: string; type?: string }>;
      };
    };
  };
  included?: OnchainPoolIncluded[];
}

interface OnchainTokenInfoResponse {
  data?: {
    id?: string;
    attributes?: {
      address?: string;
      name?: string | null;
      symbol?: string | null;
      decimals?: number | null;
      image_url?: string | null;
      description?: string | null;
      coingecko_coin_id?: string | null;
      gt_score?: number | string | null;
      gt_verified?: boolean | null;
      is_nsfw?: boolean | null;
      holders?: {
        count?: number | null;
        distribution_percentage?: {
          top_10?: string | number | null;
        } | null;
      } | null;
    };
  };
}

interface ParsedOnchainLive {
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  change24h: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  launchpadDetails: LaunchpadDetails | null;
  isBondingCurve: boolean;
  topPoolAddress: string | null;
}

interface ParsedOnchainInfo {
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  imageUrl: string | null;
  description: string | null;
  coingeckoCoinId: string | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  top10HoldersPct: number | null;
  isNsfw: boolean | null;
}

function parseLaunchpadDetails(
  raw: OnchainTokenAttributes['launchpad_details']
): { launchpadDetails: LaunchpadDetails | null; isBondingCurve: boolean } {
  if (!raw || typeof raw !== 'object') {
    return { launchpadDetails: null, isBondingCurve: false };
  }

  const graduationPercentage = parseFiniteNumber(raw.graduation_percentage);
  const completed = typeof raw.completed === 'boolean' ? raw.completed : null;
  const launchpadDetails: LaunchpadDetails = {
    graduationPercentage,
    completed,
    completedAt: typeof raw.completed_at === 'string' ? raw.completed_at : null,
    migratedDestinationPoolAddress:
      typeof raw.migrated_destination_pool_address === 'string'
        ? raw.migrated_destination_pool_address
        : null,
  };

  const isBondingCurve =
    completed === false ||
    (completed !== true &&
      graduationPercentage !== null &&
      graduationPercentage < 100);

  return { launchpadDetails, isBondingCurve };
}

async function fetchOnchainTokenLive(
  mint: string
): Promise<ParsedOnchainLive | null> {
  return getOrSetCoinGeckoCache<ParsedOnchainLive | null>(
    `cg:onchain:token:${mint}`,
    COINGECKO_LIVE_TTL_MS,
    async () => {
      try {
        const res = await fetchCoinGecko<OnchainTokenResponse>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`
        );
        const attrs = res.data?.attributes;
        if (!attrs) return null;

        const topPool = (res.included || []).find((inc) => inc.type === 'pool') || res.included?.[0];
        const relPoolId = res.data?.relationships?.top_pools?.data?.[0]?.id;
        const topPoolAddress =
          (topPool?.attributes?.address && isValidSolanaAddress(topPool.attributes.address)
            ? topPool.attributes.address
            : null) || stripNetworkPrefix(relPoolId);

        const { launchpadDetails, isBondingCurve } = parseLaunchpadDetails(
          attrs.launchpad_details
        );

        return {
          symbol: attrs.symbol ?? null,
          name: attrs.name ?? null,
          decimals: typeof attrs.decimals === 'number' ? attrs.decimals : null,
          imageUrl: attrs.image_url ?? null,
          coingeckoCoinId: attrs.coingecko_coin_id ?? null,
          priceUsd: parseFiniteNumber(attrs.price_usd),
          change24h:
            parseFiniteNumber(attrs.price_change_percentage?.h24) ??
            parseFiniteNumber(topPool?.attributes?.price_change_percentage?.h24),
          fdvUsd: parseFiniteNumber(attrs.fdv_usd),
          marketCapUsd: parseFiniteNumber(attrs.market_cap_usd),
          liquidityUsd: parseFiniteNumber(attrs.total_reserve_in_usd),
          volume24hUsd:
            parseFiniteNumber(attrs.volume_usd?.h24) ??
            parseFiniteNumber(topPool?.attributes?.volume_usd?.h24),
          launchpadDetails,
          isBondingCurve,
          topPoolAddress,
        };
      } catch {
        return null;
      }
    }
  );
}

async function fetchOnchainTokenInfo(
  mint: string
): Promise<ParsedOnchainInfo | null> {
  return getOrSetCoinGeckoCache<ParsedOnchainInfo | null>(
    `cg:onchain:info:${mint}`,
    COINGECKO_META_TTL_MS,
    async () => {
      try {
        const res = await fetchCoinGecko<OnchainTokenInfoResponse>(
          `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`
        );
        const attrs = res.data?.attributes;
        if (!attrs) return null;

        return {
          symbol: attrs.symbol ?? null,
          name: attrs.name ?? null,
          decimals: typeof attrs.decimals === 'number' ? attrs.decimals : null,
          imageUrl: attrs.image_url ?? null,
          description:
            typeof attrs.description === 'string' && attrs.description.trim()
              ? attrs.description.trim()
              : null,
          coingeckoCoinId: attrs.coingecko_coin_id ?? null,
          gtScore: parseFiniteNumber(attrs.gt_score),
          gtVerified:
            typeof attrs.gt_verified === 'boolean' ? attrs.gt_verified : null,
          top10HoldersPct: parseFiniteNumber(
            attrs.holders?.distribution_percentage?.top_10
          ),
          isNsfw: typeof attrs.is_nsfw === 'boolean' ? attrs.is_nsfw : null,
        };
      } catch {
        // Plan-gated (403), unindexed (404), or transient error degrades gracefully
        return null;
      }
    }
  );
}

function buildTokenSnapshot(params: {
  mint: string;
  contractDetail?: CoinGeckoCoinDetailResponse | null;
  onchainLive?: ParsedOnchainLive | null;
  onchainInfo?: ParsedOnchainInfo | null;
}): TokenSnapshot {
  const { mint, contractDetail, onchainLive, onchainInfo } = params;
  const canonical = CANONICAL_SOLANA_TOKENS[mint];
  const isNsfw = onchainInfo?.isNsfw ?? null;

  const contractPrice = contractDetail?.market_data?.current_price?.usd ?? null;
  const onchainPrice = onchainLive?.priceUsd ?? null;
  const priceUsd = canonical
    ? contractPrice ?? onchainPrice
    : onchainPrice ?? contractPrice;

  const rawLogo =
    contractDetail?.image?.large ||
    contractDetail?.image?.small ||
    contractDetail?.image?.thumb ||
    onchainInfo?.imageUrl ||
    onchainLive?.imageUrl ||
    canonical?.logoUrl ||
    null;

  const rawDescription = onchainInfo?.description ?? null;

  return {
    mint,
    symbol:
      sanitizeTokenLabel(
        contractDetail?.symbol ||
          onchainLive?.symbol ||
          onchainInfo?.symbol ||
          canonical?.symbol ||
          '',
        16
      ).toUpperCase() || mint.slice(0, 4).toUpperCase(),
    name:
      sanitizeTokenLabel(
        contractDetail?.name ||
          onchainLive?.name ||
          onchainInfo?.name ||
          canonical?.name ||
          'Unknown Token',
        48
      ) || 'Unknown Token',
    logoUrl: isNsfw === true ? null : sanitizeImageUrl(rawLogo),
    coingeckoId:
      contractDetail?.id ||
      onchainInfo?.coingeckoCoinId ||
      onchainLive?.coingeckoCoinId ||
      canonical?.coingeckoId ||
      null,
    network: 'solana',
    decimals:
      contractDetail?.detail_platforms?.solana?.decimal_place ??
      onchainLive?.decimals ??
      onchainInfo?.decimals ??
      canonical?.decimals ??
      null,
    priceUsd,
    change24h:
      contractDetail?.market_data?.price_change_percentage_24h ??
      onchainLive?.change24h ??
      null,
    change7d: contractDetail?.market_data?.price_change_percentage_7d ?? null,
    marketCapUsd:
      contractDetail?.market_data?.market_cap?.usd ??
      onchainLive?.marketCapUsd ??
      null,
    fdvUsd:
      onchainLive?.fdvUsd ??
      contractDetail?.market_data?.fully_diluted_valuation?.usd ??
      null,
    volume24hUsd:
      contractDetail?.market_data?.total_volume?.usd ??
      onchainLive?.volume24hUsd ??
      null,
    liquidityUsd:
      onchainLive?.liquidityUsd ??
      contractDetail?.market_data?.total_value_locked?.usd ??
      null,
    lastUpdated: contractDetail?.last_updated || new Date().toISOString(),
    gtScore: onchainInfo?.gtScore ?? null,
    gtVerified: onchainInfo?.gtVerified ?? null,
    top10HoldersPct: onchainInfo?.top10HoldersPct ?? null,
    isNsfw,
    description: isNsfw === true ? null : rawDescription,
    launchpadDetails: onchainLive?.launchpadDetails ?? null,
    isBondingCurve: onchainLive?.isBondingCurve ?? false,
    topPoolAddress: onchainLive?.topPoolAddress ?? null,
  };
}

/**
 * Resolves a Solana token strictly by its base58 mint address via CoinGecko
 * (supporting both CoinGecko main catalog and Onchain DEX/launchpad APIs).
 */
export async function getSolanaTokenByMint(
  mintInput: string
): Promise<TokenSnapshot | null> {
  const mint = mintInput.trim();
  if (!isValidSolanaAddress(mint)) return null;

  return getOrSetCoinGeckoCache<TokenSnapshot | null>(
    `cg:mint:${mint}`,
    COINGECKO_LIVE_TTL_MS,
    async () => {
      if (mint === NATIVE_SOL_MINT) {
        const [coinRes, infoRes] = await Promise.allSettled([
          fetchCoinGecko<CoinGeckoCoinDetailResponse>(
            '/coins/solana?localization=false&tickers=false&community_data=false&developer_data=false'
          ),
          fetchOnchainTokenInfo(NATIVE_SOL_MINT),
        ]);

        const contractDetail =
          coinRes.status === 'fulfilled' ? coinRes.value : null;
        if (!contractDetail) return null;

        return buildTokenSnapshot({
          mint,
          contractDetail,
          onchainInfo: infoRes.status === 'fulfilled' ? infoRes.value : null,
        });
      }

      const [liveRes, infoRes] = await Promise.allSettled([
        fetchOnchainTokenLive(mint),
        fetchOnchainTokenInfo(mint),
      ]);

      const onchainLive = liveRes.status === 'fulfilled' ? liveRes.value : null;
      const onchainInfo = infoRes.status === 'fulfilled' ? infoRes.value : null;

      const shouldFetchContract =
        Boolean(CANONICAL_SOLANA_TOKENS[mint]) ||
        Boolean(onchainInfo?.coingeckoCoinId || onchainLive?.coingeckoCoinId) ||
        !onchainLive;

      let contractDetail: CoinGeckoCoinDetailResponse | null = null;
      if (shouldFetchContract) {
        try {
          contractDetail = await fetchCoinGecko<CoinGeckoCoinDetailResponse>(
            `/coins/solana/contract/${encodeURIComponent(mint)}`
          );
        } catch {
          contractDetail = null;
        }
      }

      if (!contractDetail && !onchainLive) {
        return null;
      }

      return buildTokenSnapshot({
        mint,
        contractDetail,
        onchainLive,
        onchainInfo,
      });
    }
  );
}

interface CoinGeckoMarketChartResponse {
  prices?: [number, number][];
}

interface OnchainOhlcvResponse {
  data?: {
    attributes?: {
      ohlcv_list?: [number, number, number, number, number, number][];
    };
  };
}

async function fetchOnchainPoolOhlcv(
  poolAddress: string,
  days: '1' | '7' | '30'
): Promise<OhlcCandle[]> {
  const timeframe = days === '30' ? 'day' : 'hour';
  const aggregate = days === '7' ? '&aggregate=4' : '';
  const limit = days === '1' ? 24 : days === '7' ? 42 : 30;

  try {
    const res = await fetchCoinGecko<OnchainOhlcvResponse>(
      `/onchain/networks/solana/pools/${encodeURIComponent(
        poolAddress
      )}/ohlcv/${timeframe}?limit=${limit}${aggregate}`
    );
    const list = res.data?.attributes?.ohlcv_list || [];
    return list
      .map(([tsSec, open, high, low, close]) => ({
        timestamp: tsSec * 1000,
        open,
        high,
        low,
        close,
      }))
      .filter((c) => Number.isFinite(c.close))
      .sort((a, b) => a.timestamp - b.timestamp);
  } catch {
    return [];
  }
}

export async function getTokenMarketChart(
  mintInput: string,
  days: '1' | '7' | '30' = '1'
): Promise<TokenChartData | null> {
  const mint = mintInput.trim();
  if (!isValidSolanaAddress(mint)) return null;

  const ttlMs = days === '1' ? COINGECKO_LIVE_TTL_MS : COINGECKO_META_TTL_MS;

  return getOrSetCoinGeckoCache<TokenChartData | null>(
    `cg:chart:${mint}:${days}`,
    ttlMs,
    async () => {
      try {
        const path =
          mint === NATIVE_SOL_MINT
            ? `/coins/solana/market_chart?vs_currency=usd&days=${days}`
            : `/coins/solana/contract/${encodeURIComponent(
                mint
              )}/market_chart?vs_currency=usd&days=${days}`;

        const raw = await fetchCoinGecko<CoinGeckoMarketChartResponse>(path);
        const points: MarketChartPoint[] = (raw.prices || []).map(
          ([timestamp, priceUsd]) => ({
            timestamp,
            priceUsd,
          })
        );

        if (points.length > 0) {
          return {
            mint,
            days,
            points,
            lastUpdated: new Date().toISOString(),
          };
        }
      } catch {
        // Fall through to Onchain DEX pool OHLCV fallback
      }

      if (mint !== NATIVE_SOL_MINT) {
        const onchainLive = await fetchOnchainTokenLive(mint);
        if (onchainLive?.topPoolAddress) {
          const candles = await fetchOnchainPoolOhlcv(
            onchainLive.topPoolAddress,
            days
          );
          if (candles.length > 0) {
            return {
              mint,
              days,
              points: candles.map((c) => ({
                timestamp: c.timestamp,
                priceUsd: c.close,
              })),
              lastUpdated: new Date().toISOString(),
            };
          }
        }
      }

      return null;
    }
  );
}

interface CoinGeckoSearchResponse {
  coins?: Array<{
    id: string;
    name: string;
    symbol: string;
    market_cap_rank?: number | null;
    thumb?: string;
    large?: string;
  }>;
}

interface OnchainSearchPoolsResponse {
  data?: Array<{
    id?: string;
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
    };
  }>;
}

/**
 * Searches for Solana tokens by mint address, symbol, or name.
 * Resolves standard CoinGecko listings AND Solana DEX/launchpad tokens.
 */
export async function searchSolanaTokens(
  queryInput: string
): Promise<TokenSnapshot[]> {
  const query = queryInput.trim().replace(/^\$/, '');
  if (!query) return [];

  if (isValidSolanaAddress(query)) {
    const exact = await getSolanaTokenByMint(query);
    return exact ? [exact] : [];
  }

  return getOrSetCoinGeckoCache<TokenSnapshot[]>(
    `cg:search:${query.toLowerCase()}`,
    COINGECKO_LIVE_TTL_MS,
    async () => {
      const results: TokenSnapshot[] = [];
      const seenMints = new Set<string>();

      const canonicalMatch = CANONICAL_BY_SYMBOL[query.toUpperCase()];
      if (canonicalMatch) {
        const snap = await getSolanaTokenByMint(canonicalMatch.mint);
        if (snap) {
          results.push(snap);
          seenMints.add(snap.mint);
        }
      }

      try {
        const searchRes = await fetchCoinGecko<CoinGeckoSearchResponse>(
          `/search?query=${encodeURIComponent(query)}`
        );
        const topCandidates = (searchRes.coins || []).slice(0, 6);

        const detailResults = await Promise.allSettled(
          topCandidates.map(async (coin) => {
            const detail = await fetchCoinGecko<CoinGeckoCoinDetailResponse>(
              `/coins/${encodeURIComponent(
                coin.id
              )}?localization=false&tickers=false&community_data=false&developer_data=false`
            );
            const solanaMint =
              detail.id === 'solana'
                ? NATIVE_SOL_MINT
                : detail.platforms?.solana ||
                  detail.detail_platforms?.solana?.contract_address;
            if (!solanaMint || !isValidSolanaAddress(solanaMint)) return null;
            return await getSolanaTokenByMint(solanaMint);
          })
        );

        for (const item of detailResults) {
          if (
            item.status === 'fulfilled' &&
            item.value &&
            !seenMints.has(item.value.mint)
          ) {
            seenMints.add(item.value.mint);
            results.push(item.value);
          }
        }
      } catch (err) {
        console.warn(
          'CoinGecko search failed:',
          err instanceof Error ? err.message : err
        );
      }

      // Supplement with Onchain DEX pool search when standard search yields < 3 Solana matches
      if (results.length < 3) {
        try {
          const poolSearch = await fetchCoinGecko<OnchainSearchPoolsResponse>(
            `/onchain/search/pools?query=${encodeURIComponent(
              query
            )}&network=solana&include=base_token`
          );
          const candidateMints: string[] = [];
          for (const pool of poolSearch.data || []) {
            const mint = stripNetworkPrefix(
              pool.relationships?.base_token?.data?.id
            );
            if (mint && !seenMints.has(mint) && !candidateMints.includes(mint)) {
              candidateMints.push(mint);
            }
            if (candidateMints.length >= 4) break;
          }

          if (candidateMints.length > 0) {
            const dexResolved = await Promise.allSettled(
              candidateMints.map((m) => getSolanaTokenByMint(m))
            );
            for (const item of dexResolved) {
              if (
                item.status === 'fulfilled' &&
                item.value &&
                !seenMints.has(item.value.mint)
              ) {
                seenMints.add(item.value.mint);
                results.push(item.value);
              }
            }
          }
        } catch {
          // Non-fatal onchain pool search fallback
        }
      }

      return results.slice(0, 10);
    }
  );
}

interface CoinGeckoTrendingResponse {
  coins?: Array<{
    item: {
      id: string;
      name: string;
      symbol: string;
      thumb?: string;
      small?: string;
      large?: string;
    };
  }>;
}

interface CoinGeckoMarketCoin {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  current_price?: number | null;
  price_change_percentage_24h?: number | null;
  market_cap?: number | null;
  total_volume?: number | null;
  last_updated?: string;
}

export async function getTrendingSolanaTokens(): Promise<TokenSnapshot[]> {
  return getOrSetCoinGeckoCache<TokenSnapshot[]>(
    'cg:trending:solana',
    COINGECKO_LIVE_TTL_MS,
    async () => {
      const snapshots: TokenSnapshot[] = [];
      const seenMints = new Set<string>();

      const canonicalList = Object.values(CANONICAL_SOLANA_TOKENS);
      const idsParam = canonicalList.map((t) => t.coingeckoId).join(',');

      try {
        const markets = await fetchCoinGecko<CoinGeckoMarketCoin[]>(
          `/coins/markets?vs_currency=usd&ids=${encodeURIComponent(
            idsParam
          )}&order=market_cap_desc&sparkline=false`
        );

        const byId = new Map(markets.map((m) => [m.id, m]));
        for (const canon of canonicalList) {
          const m = byId.get(canon.coingeckoId);
          seenMints.add(canon.mint);
          snapshots.push({
            mint: canon.mint,
            symbol: canon.symbol,
            name: canon.name,
            logoUrl: sanitizeImageUrl(m?.image || canon.logoUrl),
            coingeckoId: canon.coingeckoId,
            network: 'solana',
            decimals: canon.decimals,
            priceUsd: m?.current_price ?? null,
            change24h: m?.price_change_percentage_24h ?? null,
            marketCapUsd: m?.market_cap ?? null,
            volume24hUsd: m?.total_volume ?? null,
            liquidityUsd: null,
            lastUpdated: m?.last_updated || new Date().toISOString(),
          });
        }
      } catch (err) {
        console.warn(
          'CoinGecko markets fetch failed:',
          err instanceof Error ? err.message : err
        );
      }

      try {
        const trending =
          await fetchCoinGecko<CoinGeckoTrendingResponse>('/search/trending');
        const topTrending = (trending.coins || []).slice(0, 6);
        const resolved = await Promise.allSettled(
          topTrending.map(async (entry) => {
            const detail = await fetchCoinGecko<CoinGeckoCoinDetailResponse>(
              `/coins/${encodeURIComponent(
                entry.item.id
              )}?localization=false&tickers=false&community_data=false&developer_data=false`
            );
            const solanaMint =
              detail.id === 'solana'
                ? NATIVE_SOL_MINT
                : detail.platforms?.solana ||
                  detail.detail_platforms?.solana?.contract_address;
            if (!solanaMint || !isValidSolanaAddress(solanaMint)) return null;
            return buildTokenSnapshot({ mint: solanaMint, contractDetail: detail });
          })
        );

        for (const item of resolved) {
          if (
            item.status === 'fulfilled' &&
            item.value &&
            !seenMints.has(item.value.mint)
          ) {
            seenMints.add(item.value.mint);
            snapshots.push(item.value);
          }
        }
      } catch (err) {
        console.warn(
          'CoinGecko trending fetch failed:',
          err instanceof Error ? err.message : err
        );
      }

      return snapshots;
    }
  );
}

export async function getTokenOhlc(
  mintInput: string,
  coingeckoId?: string | null,
  days: '1' | '7' | '30' = '30'
): Promise<OhlcCandle[]> {
  const mint = mintInput.trim();
  if (!isValidSolanaAddress(mint)) return [];

  return getOrSetCoinGeckoCache<OhlcCandle[]>(
    `cg:ohlc:${mint}:${days}`,
    COINGECKO_META_TTL_MS,
    async () => {
      const coinId =
        mint === NATIVE_SOL_MINT ? 'solana' : coingeckoId || null;

      if (coinId) {
        try {
          const raw = await fetchCoinGecko<
            [number, number, number, number, number][]
          >(
            `/coins/${encodeURIComponent(
              coinId
            )}/ohlc?vs_currency=usd&days=${days}`
          );
          if (Array.isArray(raw) && raw.length > 0) {
            return raw.map(([timestamp, open, high, low, close]) => ({
              timestamp,
              open,
              high,
              low,
              close,
            }));
          }
        } catch (err) {
          console.warn(
            `CoinGecko OHLC fallback for ${mint}:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      // Onchain DEX pool OHLCV fallback for DEX-only / launchpad tokens
      if (mint !== NATIVE_SOL_MINT) {
        const onchainLive = await fetchOnchainTokenLive(mint);
        if (onchainLive?.topPoolAddress) {
          const dexCandles = await fetchOnchainPoolOhlcv(
            onchainLive.topPoolAddress,
            days
          );
          if (dexCandles.length > 0) {
            return dexCandles;
          }
          // For brand-new tokens with < 1 day of history, try hourly candles
          if (days === '30') {
            const hourlyCandles = await fetchOnchainPoolOhlcv(
              onchainLive.topPoolAddress,
              '1'
            );
            if (hourlyCandles.length > 0) {
              return hourlyCandles;
            }
          }
        }
      }

      const chart = await getTokenMarketChart(mint, days);
      if (!chart || chart.points.length === 0) return [];

      const points = chart.points;
      const bucketSize = Math.max(1, Math.floor(points.length / 30));
      const candles: OhlcCandle[] = [];
      for (let i = 0; i < points.length; i += bucketSize) {
        const slice = points.slice(i, i + bucketSize);
        const prices = slice.map((p) => p.priceUsd);
        candles.push({
          timestamp: slice[0].timestamp,
          open: slice[0].priceUsd,
          high: Math.max(...prices),
          low: Math.min(...prices),
          close: slice[slice.length - 1].priceUsd,
        });
      }
      return candles;
    }
  );
}

/**
 * Fetches batch USD prices and 24h changes for a list of Solana mints.
 */
export async function getUsdPricesByMints(
  mints: string[]
): Promise<Record<string, { priceUsd: number | null; change24h: number | null }>> {
  const uniqueMints = Array.from(
    new Set(mints.map((m) => m.trim()).filter(isValidSolanaAddress))
  );
  const result: Record<
    string,
    { priceUsd: number | null; change24h: number | null }
  > = {};
  if (uniqueMints.length === 0) return result;

  const hasSol = uniqueMints.includes(NATIVE_SOL_MINT);
  const splMints = uniqueMints.filter((m) => m !== NATIVE_SOL_MINT);

  if (hasSol) {
    try {
      result[NATIVE_SOL_MINT] = await getOrSetCoinGeckoCache(
        `cg:price:${NATIVE_SOL_MINT}`,
        COINGECKO_LIVE_TTL_MS,
        async () => {
          const solData = await fetchCoinGecko<{
            solana?: { usd?: number; usd_24h_change?: number };
          }>(
            '/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true'
          );
          const priceUsd = solData.solana?.usd ?? null;
          if (priceUsd === null) {
            throw new Error('SOL price unavailable');
          }
          return {
            priceUsd,
            change24h: solData.solana?.usd_24h_change ?? null,
          };
        }
      );
    } catch {
      result[NATIVE_SOL_MINT] = { priceUsd: null, change24h: null };
    }
  }

  if (splMints.length > 0) {
    const missingForBatch: string[] = [];
    await Promise.all(
      splMints.map(async (mint) => {
        const cached = await getOrSetCoinGeckoCache<{
          priceUsd: number | null;
          change24h: number | null;
        } | null>(
          `cg:price:${mint}`,
          COINGECKO_LIVE_TTL_MS,
          async () => null
        );
        if (cached) {
          result[mint] = cached;
        } else {
          missingForBatch.push(mint);
        }
      })
    );

    for (let i = 0; i < missingForBatch.length; i += 40) {
      const batch = missingForBatch.slice(i, i + 40);
      const unresolvedMints: string[] = [];

      try {
        const data = await fetchCoinGecko<
          Record<string, { usd?: number; usd_24h_change?: number }>
        >(
          `/simple/token_price/solana?contract_addresses=${encodeURIComponent(
            batch.join(',')
          )}&vs_currencies=usd&include_24hr_change=true`
        );
        for (const mint of batch) {
          const raw = data[mint] || data[mint.toLowerCase()];
          if (raw?.usd !== undefined && raw.usd !== null) {
            const entry = {
              priceUsd: raw.usd,
              change24h: raw.usd_24h_change ?? null,
            };
            result[mint] = await getOrSetCoinGeckoCache(
              `cg:price:${mint}`,
              COINGECKO_LIVE_TTL_MS,
              async () => entry
            );
          } else {
            unresolvedMints.push(mint);
          }
        }
      } catch {
        unresolvedMints.push(...batch);
      }

      if (unresolvedMints.length > 0) {
        try {
          const onchainPrices = await fetchCoinGecko<{
            data?: {
              attributes?: {
                token_prices?: Record<string, string | number | null>;
              };
            };
          }>(
            `/onchain/simple/networks/solana/token_price/${encodeURIComponent(
              unresolvedMints.join(',')
            )}`
          );
          const priceMap =
            onchainPrices.data?.attributes?.token_prices || {};
          for (const mint of unresolvedMints) {
            const rawPrice = parseFiniteNumber(
              priceMap[mint] ?? priceMap[mint.toLowerCase()]
            );
            const entry = { priceUsd: rawPrice, change24h: null };
            result[mint] =
              rawPrice !== null
                ? await getOrSetCoinGeckoCache(
                    `cg:price:${mint}`,
                    COINGECKO_LIVE_TTL_MS,
                    async () => entry
                  )
                : entry;
          }
        } catch {
          for (const mint of unresolvedMints) {
            result[mint] = { priceUsd: null, change24h: null };
          }
        }
      }
    }
  }

  return result;
}

/**
 * Fetches cached USD FX conversion rates via CoinGecko (5-minute TTL).
 */
export async function getFxRates(): Promise<
  Record<'usd' | 'eur' | 'gbp' | 'ngn', number>
> {
  return getOrSetCoinGeckoCache(
    'cg:fx:usd-coin',
    COINGECKO_META_TTL_MS,
    async () => {
      try {
        const res = await fetchCoinGecko<{
          'usd-coin'?: {
            usd?: number;
            eur?: number;
            gbp?: number;
            ngn?: number;
          };
        }>('/simple/price?ids=usd-coin&vs_currencies=usd,eur,gbp,ngn');
        const rates = res['usd-coin'];
        return {
          usd: parseFiniteNumber(rates?.usd) ?? 1,
          eur: parseFiniteNumber(rates?.eur) ?? 0.92,
          gbp: parseFiniteNumber(rates?.gbp) ?? 0.79,
          ngn: parseFiniteNumber(rates?.ngn) ?? 1500,
        };
      } catch {
        return { usd: 1, eur: 0.92, gbp: 0.79, ngn: 1500 };
      }
    }
  );
}
