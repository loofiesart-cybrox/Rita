import { SafeDomainError } from '@/lib/auth/session';
import type { JupiterTokenAudit, TokenSafetyInfo } from '@/types';

export interface JupiterOrderResponse {
  requestId: string;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct?: string;
  priceImpact?: number;
  inUsdValue?: number;
  outUsdValue?: number;
  swapUsdValue?: number;
  transaction: string;
  gasless?: boolean;
  signatureFeePayer?: string | null;
  taker?: string | null;
  feeMint?: string | null;
  signatureFeeLamports?: number;
  prioritizationFeeLamports?: number;
  rentFeeLamports?: number;
  errorCode?: number | null;
  errorMessage?: string | null;
  error?: string | null;
  routePlan: Array<{
    percent: number;
    bps?: number;
    swapInfo: {
      ammKey: string;
      label?: string;
      inputMint: string;
      outputMint: string;
      inAmount: string;
      outAmount: string;
    };
  }>;
}

export interface JupiterExecuteResponse {
  status: string;
  signature?: string;
  slot?: string;
  error?: string;
  code: number;
  totalInputAmount?: string;
  totalOutputAmount?: string;
  timedOut?: boolean;
}

interface JupiterTokenSearchItem {
  id?: string;
  mint?: string;
  address?: string;
  symbol?: string;
  name?: string;
  isVerified?: boolean | null;
  organicScore?: number | null;
  audit?: {
    mintAuthorityDisabled?: boolean | null;
    freezeAuthorityDisabled?: boolean | null;
    topHoldersPercentage?: number | null;
    isSus?: boolean | null;
  } | null;
}

const JUPITER_V2_BASE = 'https://api.jup.ag/swap/v2';
const JUPITER_TOKENS_V2_BASE = 'https://api.jup.ag/tokens/v2';
const TOKEN_SAFETY_CACHE_TTL_MS = 60_000;
const TOKEN_SAFETY_TIMEOUT_MS = 2_500;
export const GASLESS_MIN_USD = 10;

export function isGaslessSwapEligible(params: {
  order: Pick<
    JupiterOrderResponse,
    | 'transaction'
    | 'signatureFeePayer'
    | 'gasless'
    | 'inUsdValue'
    | 'swapUsdValue'
    | 'inputMint'
    | 'inAmount'
  >;
  takerAddress: string;
  estimatedUsdValue?: number | null;
}): boolean {
  const { order, takerAddress, estimatedUsdValue } = params;
  if (!order.transaction) return false;
  if (!order.signatureFeePayer || order.signatureFeePayer === takerAddress) {
    return false;
  }

  const usdValue =
    typeof order.inUsdValue === 'number' && Number.isFinite(order.inUsdValue)
      ? order.inUsdValue
      : typeof order.swapUsdValue === 'number' &&
        Number.isFinite(order.swapUsdValue)
      ? order.swapUsdValue
      : typeof estimatedUsdValue === 'number' &&
        Number.isFinite(estimatedUsdValue)
      ? estimatedUsdValue
      : order.inputMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
      ? Number(order.inAmount) / 1_000_000
      : null;

  if (usdValue !== null && usdValue < GASLESS_MIN_USD) {
    return false;
  }
  return true;
}

const tokenSafetyCache = new Map<
  string,
  {
    expiresAt: number;
    value: Omit<TokenSafetyInfo, 'warnings' | 'hasRiskFlag'> | null;
  }
>();

function getJupiterApiKey(): string {
  return (process.env.JUPITER_API_KEY || '').split('#')[0].trim();
}

function requireJupiterHeaders(): Record<string, string> {
  const apiKey = getJupiterApiKey();
  if (!apiKey) {
    throw new SafeDomainError('Jupiter API key not configured', 503);
  }
  return {
    Accept: 'application/json',
    'x-api-key': apiKey,
  };
}

export function mapJupiterOrderErrorCode(
  errorCode?: number | null,
  fallback?: string | null
): { message: string; needsDeposit: boolean } {
  const numericCode =
    errorCode !== null && errorCode !== undefined && Number.isFinite(Number(errorCode))
      ? Number(errorCode)
      : null;

  switch (numericCode) {
    case 1:
      return { message: 'Insufficient token balance', needsDeposit: true };
    case 2:
      return { message: 'Not enough SOL for network fees', needsDeposit: true };
    case 3:
      return {
        message: 'Add a small amount of SOL or swap ~$10+ for gasless execution',
        needsDeposit: true,
      };
    default:
      return {
        message:
          fallback ||
          'Jupiter could not construct an executable swap transaction for this wallet.',
        needsDeposit: false,
      };
  }
}

export function mapJupiterExecuteErrorCode(
  code?: number | null,
  fallback?: string | null
): { message: string; expired: boolean } {
  const numericCode =
    code !== null && code !== undefined && Number.isFinite(Number(code))
      ? Number(code)
      : null;

  if (
    numericCode === -1 ||
    numericCode === -1005 ||
    numericCode === -2003 ||
    (fallback && /expired|blockhash/i.test(fallback))
  ) {
    return {
      message: 'Quote expired — refresh quote',
      expired: true,
    };
  }
  if (numericCode === -1006 || numericCode === -2005) {
    return {
      message: 'Swap simulation failed — refresh quote and try again',
      expired: false,
    };
  }
  if (numericCode === 1) {
    return { message: 'Insufficient token balance', expired: false };
  }
  if (numericCode === 2) {
    return { message: 'Not enough SOL for network fees', expired: false };
  }
  if (numericCode === 3) {
    return {
      message: 'Add a small amount of SOL or swap ~$10+ for gasless execution',
      expired: false,
    };
  }
  return {
    message:
      fallback || 'Swap execution failed — please refresh quote and try again.',
    expired: false,
  };
}

export function extractOrderPriceImpactPct(
  order: Pick<JupiterOrderResponse, 'priceImpactPct' | 'priceImpact'>
): number | null {
  if (order.priceImpactPct !== undefined && order.priceImpactPct !== null) {
    const n = Number(order.priceImpactPct);
    if (Number.isFinite(n)) return n;
  }
  if (typeof order.priceImpact === 'number' && Number.isFinite(order.priceImpact)) {
    return order.priceImpact;
  }
  return null;
}

export function evaluateTokenSafety(
  base: Omit<TokenSafetyInfo, 'warnings' | 'hasRiskFlag'> | null,
  priceImpactPct: number | null = null,
  mint?: string
): TokenSafetyInfo | null {
  const warnings: string[] = [];

  if (base) {
    if (base.audit?.isSus) {
      warnings.push('Flagged for unusual token activity on Jupiter.');
    }
    if (base.isVerified === false) {
      warnings.push("Token is not on Jupiter's verified list.");
    }
    if (base.audit?.freezeAuthorityDisabled === false) {
      warnings.push('Freeze authority is enabled on this token.');
    }
    if (
      typeof base.audit?.topHoldersPercentage === 'number' &&
      base.audit.topHoldersPercentage > 40
    ) {
      warnings.push(
        `Top holders control ${base.audit.topHoldersPercentage.toFixed(1)}% of supply.`
      );
    }
  }

  if (priceImpactPct !== null && Math.abs(priceImpactPct) > 3) {
    warnings.push(
      `High price impact (~${Math.abs(priceImpactPct).toFixed(2)}%) on this trade.`
    );
  }

  if (!base && warnings.length === 0) {
    return null;
  }

  return {
    mint: base?.mint || mint || '',
    isVerified: base?.isVerified ?? null,
    organicScore: base?.organicScore ?? null,
    audit: base?.audit ?? null,
    warnings,
    hasRiskFlag: warnings.length > 0,
  };
}

export async function getJupiterTokenSafety(
  outputMint: string,
  priceImpactPct: number | null = null
): Promise<TokenSafetyInfo | null> {
  const apiKey = getJupiterApiKey();
  if (!apiKey) return evaluateTokenSafety(null, priceImpactPct, outputMint);

  const cached = tokenSafetyCache.get(outputMint);
  if (cached && cached.expiresAt > Date.now()) {
    return evaluateTokenSafety(cached.value, priceImpactPct, outputMint);
  }

  try {
    const url = `${JUPITER_TOKENS_V2_BASE}/search?query=${encodeURIComponent(
      outputMint
    )}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'x-api-key': apiKey,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(TOKEN_SAFETY_TIMEOUT_MS),
    });

    if (!res.ok) {
      return evaluateTokenSafety(null, priceImpactPct, outputMint);
    }

    const raw = (await res.json()) as
      | JupiterTokenSearchItem[]
      | { tokens?: JupiterTokenSearchItem[] };
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.tokens)
      ? raw.tokens
      : [];

    const match =
      list.find(
        (item) =>
          item.id === outputMint ||
          item.mint === outputMint ||
          item.address === outputMint
      ) || null;

    if (!match) {
      tokenSafetyCache.set(outputMint, {
        expiresAt: Date.now() + TOKEN_SAFETY_CACHE_TTL_MS,
        value: null,
      });
      return evaluateTokenSafety(null, priceImpactPct, outputMint);
    }

    const audit: JupiterTokenAudit | null = match.audit
      ? {
          mintAuthorityDisabled:
            typeof match.audit.mintAuthorityDisabled === 'boolean'
              ? match.audit.mintAuthorityDisabled
              : null,
          freezeAuthorityDisabled:
            typeof match.audit.freezeAuthorityDisabled === 'boolean'
              ? match.audit.freezeAuthorityDisabled
              : null,
          topHoldersPercentage:
            typeof match.audit.topHoldersPercentage === 'number' &&
            Number.isFinite(match.audit.topHoldersPercentage)
              ? match.audit.topHoldersPercentage
              : null,
          isSus: Boolean(match.audit.isSus),
        }
      : null;

    const base: Omit<TokenSafetyInfo, 'warnings' | 'hasRiskFlag'> = {
      mint: outputMint,
      isVerified:
        typeof match.isVerified === 'boolean' ? match.isVerified : false,
      organicScore:
        typeof match.organicScore === 'number' &&
        Number.isFinite(match.organicScore)
          ? match.organicScore
          : null,
      audit,
    };

    tokenSafetyCache.set(outputMint, {
      expiresAt: Date.now() + TOKEN_SAFETY_CACHE_TTL_MS,
      value: base,
    });

    return evaluateTokenSafety(base, priceImpactPct, outputMint);
  } catch {
    // Gracefully degrade when Jupiter token metadata fails or times out
    return evaluateTokenSafety(null, priceImpactPct, outputMint);
  }
}

export async function getJupiterOrder(params: {
  inputMint: string;
  outputMint: string;
  amountRaw: string;
  taker: string;
}): Promise<JupiterOrderResponse> {
  const headers = requireJupiterHeaders();

  // Strictly pass ONLY inputMint, outputMint, amount, taker so v0, MEV protection, and gasless routing stay active
  const searchParams = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountRaw,
    taker: params.taker,
  });

  const url = `${JUPITER_V2_BASE}/order?${searchParams.toString()}`;
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        cache: 'no-store',
      });

      const text = await res.text().catch(() => '');
      let parsed: JupiterOrderResponse | null = null;
      try {
        parsed = JSON.parse(text) as JupiterOrderResponse;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        if (parsed && typeof parsed === 'object' && parsed.errorCode != null) {
          return {
            ...parsed,
            transaction: parsed.transaction || '',
          };
        }
        const upstreamMsg =
          parsed?.errorMessage ||
          parsed?.error ||
          `Jupiter swap quote temporarily unavailable (${res.status})`;
        throw new SafeDomainError(
          upstreamMsg,
          res.status >= 400 && res.status < 500 ? 400 : 502
        );
      }

      if (!parsed) {
        throw new Error('Invalid response from Jupiter swap v2 order endpoint');
      }

      return {
        ...parsed,
        transaction: parsed.transaction || '',
      };
    } catch (err) {
      lastError = err;
      if (err instanceof SafeDomainError) {
        throw err;
      }
      const isNetworkErr =
        err instanceof TypeError ||
        (err instanceof Error &&
          /fetch failed|ECONNRESET|ETIMEDOUT/i.test(err.message));
      if (isNetworkErr && attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Jupiter order request failed');
}

const JUPITER_EXECUTE_TIMEOUT_MS = 45_000;

export async function executeJupiterOrder(params: {
  signedTransactionBase64: string;
  requestId: string;
}): Promise<JupiterExecuteResponse> {
  const headers = requireJupiterHeaders();

  let res: Response;
  try {
    res = await fetch(`${JUPITER_V2_BASE}/execute`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(JUPITER_EXECUTE_TIMEOUT_MS),
      body: JSON.stringify({
        signedTransaction: params.signedTransactionBase64,
        requestId: params.requestId,
      }),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout) {
      return {
        status: 'Unknown',
        code: -408,
        error: 'Jupiter execution request timed out — status unknown',
        timedOut: true,
      };
    }
    throw err;
  }

  const text = await res.text().catch(() => '');
  let parsed: JupiterExecuteResponse | null = null;
  try {
    parsed = JSON.parse(text) as JupiterExecuteResponse;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    if (parsed && (parsed.code !== undefined || parsed.error)) {
      return {
        ...parsed,
        status: parsed.status || 'Failed',
        code: typeof parsed.code === 'number' ? parsed.code : res.status,
      };
    }
    throw new SafeDomainError(
      `Jupiter swap execution failed (${res.status})`,
      res.status >= 400 && res.status < 500 ? 400 : 502
    );
  }

  if (!parsed) {
    throw new Error('Invalid response from Jupiter v2 execute endpoint');
  }

  return parsed;
}

const JUPITER_ROUTE_CACHE_TTL_MS = 5 * 60_000;
const jupiterRouteCache = new Map<
  string,
  { expiresAt: number; tradable: boolean; impliedPriceUsd: number | null }
>();

export interface JupiterVerifiedToken {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoUrl: string | null;
  usdPrice: number | null;
  isVerified: boolean;
  tags: string[];
}

const jupiterSearchCache = new Map<
  string,
  { expiresAt: number; items: JupiterVerifiedToken[] }
>();

/**
 * Searches Jupiter Tokens v2 for verified Solana tokens (e.g. xStocks, Ondo, RWA).
 */
export async function searchVerifiedJupiterTokens(
  query: string
): Promise<JupiterVerifiedToken[]> {
  const clean = query.trim();
  if (!clean) return [];

  const cached = jupiterSearchCache.get(clean.toLowerCase());
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }

  const apiKey = getJupiterApiKey();
  if (!apiKey) return [];

  try {
    const res = await fetch(
      `${JUPITER_TOKENS_V2_BASE}/search?query=${encodeURIComponent(clean)}`,
      {
        headers: {
          Accept: 'application/json',
          'x-api-key': apiKey,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(3_000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      id?: string;
      mint?: string;
      address?: string;
      symbol?: string;
      name?: string;
      decimals?: number;
      icon?: string | null;
      usdPrice?: number | null;
      isVerified?: boolean | null;
      tags?: string[];
    }>;

    const items: JupiterVerifiedToken[] = (Array.isArray(data) ? data : [])
      .filter((t) => Boolean(t.id || t.mint || t.address) && t.isVerified === true)
      .map((t) => ({
        mint: String(t.id || t.mint || t.address),
        symbol: String(t.symbol || '').toUpperCase(),
        name: String(t.name || t.symbol || ''),
        decimals: typeof t.decimals === 'number' ? t.decimals : 6,
        logoUrl: t.icon || null,
        usdPrice: typeof t.usdPrice === 'number' && Number.isFinite(t.usdPrice) ? t.usdPrice : null,
        isVerified: true,
        tags: Array.isArray(t.tags) ? t.tags : [],
      }));

    jupiterSearchCache.set(clean.toLowerCase(), {
      expiresAt: Date.now() + JUPITER_ROUTE_CACHE_TTL_MS,
      items,
    });
    return items;
  } catch {
    return [];
  }
}

const ALWAYS_ROUTABLE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
]);

/**
 * Checks whether an executable Jupiter swap route (AMM or RFQ) exists for a Solana mint,
 * and returns an implied USD price from the quote when available.
 */
export async function checkJupiterRouteWithPrice(
  mint: string,
  decimals = 6
): Promise<{ tradable: boolean; impliedPriceUsd: number | null }> {
  if (!mint) return { tradable: false, impliedPriceUsd: null };
  if (ALWAYS_ROUTABLE_MINTS.has(mint)) {
    return { tradable: true, impliedPriceUsd: null };
  }

  const cached = jupiterRouteCache.get(mint);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      tradable: cached.tradable,
      impliedPriceUsd: cached.impliedPriceUsd,
    };
  }

  const apiKey = getJupiterApiKey();
  if (!apiKey) {
    return { tradable: false, impliedPriceUsd: null };
  }

  try {
    const usdcMint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const qs = new URLSearchParams({
      inputMint: usdcMint,
      outputMint: mint,
      amount: '10000000', // 10 USDC (avoids $1 dust/RFQ min-order rejections on tokenized stocks)
    });
    const res = await fetch(`${JUPITER_V2_BASE}/order?${qs.toString()}`, {
      headers: {
        Accept: 'application/json',
        'x-api-key': apiKey,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(2_500),
    });
    if (!res.ok) {
      jupiterRouteCache.set(mint, {
        expiresAt: Date.now() + 60_000,
        tradable: false,
        impliedPriceUsd: null,
      });
      return { tradable: false, impliedPriceUsd: null };
    }
    const data = (await res.json()) as Partial<JupiterOrderResponse>;
    const hasRoutePlan =
      Array.isArray(data.routePlan) && data.routePlan.length > 0;
    const hasOutAmount = Number(data.outAmount || 0) > 0;
    const tradable = Boolean((hasRoutePlan || hasOutAmount || data.transaction) && !data.errorCode);

    let impliedPriceUsd: number | null = null;
    if (tradable && hasOutAmount) {
      const uiOut = Number(data.outAmount) / Math.pow(10, decimals);
      const inUsd = typeof data.inUsdValue === 'number' && data.inUsdValue > 0 ? data.inUsdValue : 10;
      if (uiOut > 0 && Number.isFinite(inUsd / uiOut)) {
        impliedPriceUsd = inUsd / uiOut;
      }
    }

    jupiterRouteCache.set(mint, {
      expiresAt: Date.now() + JUPITER_ROUTE_CACHE_TTL_MS,
      tradable,
      impliedPriceUsd,
    });
    return { tradable, impliedPriceUsd };
  } catch {
    return { tradable: false, impliedPriceUsd: null };
  }
}

/**
 * Checks whether an executable Jupiter swap route exists for a Solana mint.
 */
export async function checkJupiterRouteAvailability(mint: string): Promise<boolean> {
  const res = await checkJupiterRouteWithPrice(mint);
  return res.tradable;
}
