import { getSupabaseAdmin } from '@/lib/database/supabase';

/** 45-second TTL for live quotes and onchain token lookups. */
export const COINGECKO_LIVE_TTL_MS = 45_000;

/** 5-minute TTL for token metadata/info and FX rates. */
export const COINGECKO_META_TTL_MS = 5 * 60_000;

const DEFAULT_MAX_LRU_ENTRIES = 500;
const SUPABASE_COOLDOWN_MS = 5 * 60_000;

export interface CoinGeckoConfig {
  tier: 'demo' | 'pro';
  apiKey: string;
  baseUrl: string;
  headerName: 'x-cg-demo-api-key' | 'x-cg-pro-api-key';
}

export class CoinGeckoHttpError extends Error {
  status: number;

  constructor(status: number, message?: string) {
    super(message || `CoinGecko service error (${status})`);
    this.name = 'CoinGeckoHttpError';
    this.status = status;
  }
}

interface MemoryCacheEntry {
  data: unknown;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let supabaseFallbackDisabledUntil = 0;

function stripEnvComment(value: string | undefined): string {
  return (value || '').split('#')[0].trim();
}

/**
 * Resolves CoinGecko Demo or Pro configuration from environment variables.
 * Demo: https://api.coingecko.com/api/v3 + x-cg-demo-api-key
 * Pro:  https://pro-api.coingecko.com/api/v3 + x-cg-pro-api-key
 */
export function getCoinGeckoConfig(): CoinGeckoConfig {
  const rawTier = stripEnvComment(process.env.COINGECKO_API_TIER).toLowerCase();
  const proKey = stripEnvComment(process.env.COINGECKO_PRO_API_KEY);
  const demoKey = stripEnvComment(process.env.COINGECKO_DEMO_API_KEY);
  const sharedKey = stripEnvComment(process.env.COINGECKO_API_KEY);

  const tier: 'demo' | 'pro' =
    rawTier === 'pro' || (!rawTier && Boolean(proKey) && !demoKey && !sharedKey)
      ? 'pro'
      : 'demo';

  const apiKey =
    sharedKey || (tier === 'pro' ? proKey : demoKey);

  return {
    tier,
    apiKey,
    baseUrl:
      tier === 'pro'
        ? 'https://pro-api.coingecko.com/api/v3'
        : 'https://api.coingecko.com/api/v3',
    headerName: tier === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key',
  };
}

/**
 * Performs a CoinGecko API GET request using Demo or Pro credentials,
 * retrying only transient network failures and 429 rate limits.
 */
export async function fetchCoinGecko<T>(path: string, retries = 2): Promise<T> {
  const { apiKey, baseUrl, headerName } = getCoinGeckoConfig();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (apiKey) {
      headers[headerName] = apiKey;
    }

    let res: Response;
    try {
      res = await fetch(url, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(6_000),
      });
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
        continue;
      }
      throw new Error(
        `CoinGecko network error: ${err instanceof Error ? err.message : 'fetch failed'}`
      );
    }

    if (res.status === 429 && attempt < retries) {
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      continue;
    }

    if (!res.ok) {
      throw new CoinGeckoHttpError(res.status);
    }

    return (await res.json()) as T;
  }

  throw new CoinGeckoHttpError(429, 'CoinGecko rate limit exceeded');
}

export function getMemoryCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.data as T;
}

export function setMemoryCached<T>(
  key: string,
  data: T,
  ttlMs: number,
  maxEntries = DEFAULT_MAX_LRU_ENTRIES
): T {
  if (ttlMs <= 0) return data;
  memoryCache.delete(key);
  memoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });

  while (memoryCache.size > maxEntries) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
  return data;
}

export function clearCoinGeckoMemoryCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  supabaseFallbackDisabledUntil = 0;
}

function isSupabaseCacheConfigured(): boolean {
  return (
    Date.now() >= supabaseFallbackDisabledUntil &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
  );
}

function handleSupabaseCacheError(err: unknown): void {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message)
      : '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /coingecko_cache/i.test(msg)
  ) {
    supabaseFallbackDisabledUntil = Date.now() + SUPABASE_COOLDOWN_MS;
  }
}

async function readSupabaseCache<T>(
  key: string
): Promise<{ data: T; remainingMs: number } | null> {
  if (!isSupabaseCacheConfigured()) return null;

  try {
    const supabase = getSupabaseAdmin();
    if (typeof supabase?.from !== 'function') return null;

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from('coingecko_cache')
      .select('payload, expires_at')
      .eq('cache_key', key)
      .gt('expires_at', nowIso)
      .maybeSingle();

    if (error) {
      handleSupabaseCacheError(error);
      return null;
    }
    if (!data || data.payload === undefined) return null;

    const expiresMs = new Date(data.expires_at).getTime();
    const remainingMs = expiresMs - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;

    return { data: data.payload as T, remainingMs };
  } catch (err) {
    handleSupabaseCacheError(err);
    return null;
  }
}

async function writeSupabaseCache(
  key: string,
  payload: unknown,
  expiresAtMs: number
): Promise<void> {
  if (!isSupabaseCacheConfigured()) return;

  try {
    const supabase = getSupabaseAdmin();
    if (typeof supabase?.from !== 'function') return;

    const { error } = await supabase.from('coingecko_cache').upsert(
      {
        cache_key: key,
        payload,
        expires_at: new Date(expiresAtMs).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'cache_key' }
    );

    if (error) {
      handleSupabaseCacheError(error);
    }
  } catch (err) {
    handleSupabaseCacheError(err);
  }
}

export interface CacheFetchOptions {
  /** Set false to keep cache strictly in-memory for this key. Defaults to true. */
  useSupabaseFallback?: boolean;
  /** Whether null/empty results should be cached. Defaults to false. */
  cacheNull?: boolean;
}

/**
 * Shared server-side cache helper: checks in-memory LRU first, deduplicates
 * concurrent in-flight requests, falls back to Supabase if configured, and
 * populates both layers on miss.
 */
export async function getOrSetCoinGeckoCache<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options: CacheFetchOptions = {}
): Promise<T> {
  const cached = getMemoryCached<T>(key);
  if (cached !== null) {
    return cached;
  }

  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return (await existingInFlight) as T;
  }

  const useSupabase = options.useSupabaseFallback !== false && isSupabaseCacheConfigured();

  const task = (async () => {
    if (useSupabase) {
      const sbHit = await readSupabaseCache<T>(key);
      if (sbHit && (sbHit.data !== null || options.cacheNull)) {
        setMemoryCached(key, sbHit.data, Math.min(ttlMs, sbHit.remainingMs));
        return sbHit.data;
      }
    }

    const fresh = await fetcher();
    const shouldCache =
      fresh !== undefined && (fresh !== null || options.cacheNull === true);

    if (shouldCache) {
      setMemoryCached(key, fresh, ttlMs);
      if (useSupabase) {
        await writeSupabaseCache(key, fresh, Date.now() + ttlMs);
      }
    }

    return fresh;
  })();

  inFlightRequests.set(key, task);
  try {
    return await task;
  } finally {
    inFlightRequests.delete(key);
  }
}
