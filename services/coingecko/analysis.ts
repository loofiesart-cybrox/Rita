import { GoogleGenAI } from '@google/genai';
import { formatCompactUsd, formatPctChange, formatUsdPrice } from '@/lib/format';
import { getSolanaTokenByMint, getTokenOhlc } from '@/services/coingecko';
import type {
  OhlcCandle,
  TechnicalBias,
  TokenSnapshot,
  TokenTechnicalAnalysis,
} from '@/types';

function computeSupportResistance(candles: OhlcCandle[]): {
  supportZone: { low: number; high: number } | null;
  resistanceZone: { low: number; high: number } | null;
} {
  if (candles.length < 4) {
    return { supportZone: null, resistanceZone: null };
  }

  const recent = candles.slice(-30);
  const swingLows: number[] = [];
  const swingHighs: number[] = [];

  for (let i = 1; i < recent.length - 1; i++) {
    if (
      recent[i].low <= recent[i - 1].low &&
      recent[i].low <= recent[i + 1].low
    ) {
      swingLows.push(recent[i].low);
    }
    if (
      recent[i].high >= recent[i - 1].high &&
      recent[i].high >= recent[i + 1].high
    ) {
      swingHighs.push(recent[i].high);
    }
  }

  const sortedLows = (
    swingLows.length >= 2 ? swingLows : recent.map((c) => c.low)
  ).sort((a, b) => a - b);
  const sortedHighs = (
    swingHighs.length >= 2 ? swingHighs : recent.map((c) => c.high)
  ).sort((a, b) => b - a);

  const supportLow = sortedLows[0];
  const supportHigh =
    sortedLows[Math.min(sortedLows.length - 1, Math.max(1, Math.floor(sortedLows.length * 0.25)))] ||
    supportLow * 1.03;

  const resistanceHigh = sortedHighs[0];
  const resistanceLow =
    sortedHighs[Math.min(sortedHighs.length - 1, Math.max(1, Math.floor(sortedHighs.length * 0.25)))] ||
    resistanceHigh * 0.97;

  return {
    supportZone: {
      low: Math.min(supportLow, supportHigh),
      high: Math.max(supportLow, supportHigh === supportLow ? supportLow * 1.02 : supportHigh),
    },
    resistanceZone: {
      low: Math.min(
        resistanceLow === resistanceHigh ? resistanceHigh * 0.98 : resistanceLow,
        resistanceHigh
      ),
      high: Math.max(resistanceLow, resistanceHigh),
    },
  };
}

function computeMa7d(candles: OhlcCandle[]): number | null {
  if (candles.length === 0) return null;
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent7d = candles.filter((c) => c.timestamp >= sevenDaysAgo);
  const sample = recent7d.length >= 3 ? recent7d : candles.slice(-7);
  const sum = sample.reduce((acc, c) => acc + c.close, 0);
  return sum / sample.length;
}

function computeRsi14(candles: OhlcCandle[]): number | null {
  if (candles.length < 15) return null;
  const closes = candles.slice(-30).map((c) => c.close);
  let gains = 0;
  let losses = 0;
  const period = Math.min(14, closes.length - 1);
  const start = closes.length - period;

  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }

  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function computeObjectiveBias(params: {
  priceUsd: number | null;
  ma7d: number | null;
  rsi14: number | null;
  change24h: number | null;
  change7d: number | null;
}): TechnicalBias {
  let score = 0;

  if (params.priceUsd !== null && params.ma7d !== null && params.ma7d > 0) {
    const pctVsMa = ((params.priceUsd - params.ma7d) / params.ma7d) * 100;
    if (pctVsMa > 1.5) score += 1;
    else if (pctVsMa < -1.5) score -= 1;
  }

  if (params.rsi14 !== null) {
    if (params.rsi14 >= 55 && params.rsi14 <= 75) score += 1;
    else if (params.rsi14 <= 45 && params.rsi14 >= 25) score -= 1;
  }

  if (params.change24h !== null) {
    if (params.change24h > 2) score += 1;
    else if (params.change24h < -2) score -= 1;
  }

  if (params.change7d !== null) {
    if (params.change7d > 3) score += 1;
    else if (params.change7d < -3) score -= 1;
  }

  if (score >= 2) return 'Bullish';
  if (score <= -2) return 'Bearish';
  return 'Neutral';
}

function buildFallbackBullets(analysis: Omit<TokenTechnicalAnalysis, 'bullets'>): string[] {
  const b1 =
    analysis.priceUsd !== null && analysis.ma7d !== null
      ? `Trading at ${formatUsdPrice(analysis.priceUsd)} vs. its 7-day moving average of ${formatUsdPrice(analysis.ma7d)} (${formatPctChange(analysis.change24h)} over 24h).`
      : `Current price is ${formatUsdPrice(analysis.priceUsd)} with a 24h move of ${formatPctChange(analysis.change24h)}.`;

  const valuationPart =
    analysis.marketCapUsd !== null
      ? `Market cap is ${formatCompactUsd(analysis.marketCapUsd)}`
      : analysis.fdvUsd != null
      ? `FDV is ${formatCompactUsd(analysis.fdvUsd)}`
      : 'Market cap is unavailable';

  const liquidityPart =
    analysis.liquidityUsd != null
      ? `${formatCompactUsd(analysis.liquidityUsd)} in DEX liquidity`
      : `${formatCompactUsd(analysis.volume24hUsd)} in 24h volume`;

  const b2 =
    analysis.supportZone && analysis.resistanceZone
      ? `30-day support sits near ${formatUsdPrice(analysis.supportZone.low)}–${formatUsdPrice(analysis.supportZone.high)} with resistance around ${formatUsdPrice(analysis.resistanceZone.low)}–${formatUsdPrice(analysis.resistanceZone.high)}.`
      : `${valuationPart} with ${liquidityPart}.`;

  const b3 =
    analysis.rsi14 !== null
      ? `14-period RSI is ${analysis.rsi14} (${analysis.rsi14 > 70 ? 'elevated momentum' : analysis.rsi14 < 30 ? 'oversold territory' : 'balanced range'}), pointing to an objective ${analysis.bias} bias.`
      : analysis.isBondingCurve
      ? `Currently trading on an ungraduated launchpad bonding curve with ${liquidityPart}.`
      : `24h trading volume is ${formatCompactUsd(analysis.volume24hUsd)}, giving an objective ${analysis.bias} posture.`;

  return [b1, b2, b3];
}

async function generateConciseBullets(
  metrics: Omit<TokenTechnicalAnalysis, 'bullets'>
): Promise<string[]> {
  const compactPayload = {
    symbol: metrics.symbol,
    name: metrics.name,
    priceUsd: metrics.priceUsd,
    change24hPct: metrics.change24h,
    change7dPct: metrics.change7d,
    marketCapUsd: metrics.marketCapUsd,
    fdvUsd: metrics.fdvUsd ?? null,
    liquidityUsd: metrics.liquidityUsd ?? null,
    volume24hUsd: metrics.volume24hUsd,
    ma7d: metrics.ma7d,
    rsi14: metrics.rsi14,
    supportZone: metrics.supportZone,
    resistanceZone: metrics.resistanceZone,
    bias: metrics.bias,
    gtVerified: metrics.gtVerified ?? null,
    top10HoldersPct: metrics.top10HoldersPct ?? null,
    isBondingCurve: metrics.isBondingCurve ?? false,
  };

  const prompt = `Summarize these exact computed metrics for ${metrics.name} ($${metrics.symbol}) in 3 concise, plain-English bullet points for an everyday consumer. Do not give financial advice, do not invent numbers, and do not mention missing data as zero. Return ONLY a JSON array of 3 short strings.\n\nMetrics:\n${JSON.stringify(compactPayload)}`;

  const parseBullets = (raw: string): string[] | null => {
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return null;
    try {
      const arr = JSON.parse(match[0]);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      return null;
    }
    return null;
  };

  const groqKey = process.env.GROQ_API_KEY?.trim();
  const groqModels = [
    process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
  ];

  if (groqKey) {
    for (const model of Array.from(new Set(groqModels))) {
      try {
        const res = await fetch(
          'https://api.groq.com/openai/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [
                {
                  role: 'system',
                  content:
                    'You output ONLY a JSON array of 3 short, objective market summary strings. Never give financial advice.',
                },
                { role: 'user', content: prompt },
              ],
              temperature: 0.2,
            }),
          }
        );

        if (res.status === 429 || res.status === 503) continue;
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const parsed = parseBullets(data.choices?.[0]?.message?.content || '');
          if (parsed && parsed.length === 3) return parsed;
        }
      } catch {
        // Continue to next fallback
      }
    }
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const resp = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
        contents: prompt,
        config: { temperature: 0.2 },
      });
      const parsed = parseBullets(resp.text || '');
      if (parsed && parsed.length === 3) return parsed;
    } catch {
      // Fall back to deterministic bullets
    }
  }

  return buildFallbackBullets(metrics);
}

export async function analyzeSolanaToken(
  mint: string,
  preloadedSnapshot?: TokenSnapshot | null
): Promise<{ token: TokenSnapshot; analysis: TokenTechnicalAnalysis }> {
  const token = preloadedSnapshot || (await getSolanaTokenByMint(mint));
  if (!token) {
    throw new Error('Could not resolve that Solana token on CoinGecko');
  }

  const candles = await getTokenOhlc(token.mint, token.coingeckoId, '30');
  const { supportZone, resistanceZone } = computeSupportResistance(candles);
  const ma7d = computeMa7d(candles);
  const rsi14 = computeRsi14(candles);
  const bias = computeObjectiveBias({
    priceUsd: token.priceUsd,
    ma7d,
    rsi14,
    change24h: token.change24h,
    change7d: token.change7d ?? null,
  });

  // Downsample candles slightly if large so message metadata stays crisp
  const step = Math.max(1, Math.floor(candles.length / 45));
  const sampledCandles = candles.filter((_, idx) => idx % step === 0);

  const baseMetrics: Omit<TokenTechnicalAnalysis, 'bullets'> = {
    mint: token.mint,
    symbol: token.symbol,
    name: token.name,
    coingeckoId: token.coingeckoId ?? null,
    priceUsd: token.priceUsd,
    change24h: token.change24h,
    change7d: token.change7d ?? null,
    marketCapUsd: token.marketCapUsd,
    fdvUsd: token.fdvUsd ?? null,
    volume24hUsd: token.volume24hUsd,
    liquidityUsd: token.liquidityUsd ?? null,
    supportZone,
    resistanceZone,
    ma7d,
    rsi14,
    bias,
    candles: sampledCandles,
    lastUpdated: token.lastUpdated,
    gtScore: token.gtScore ?? null,
    gtVerified: token.gtVerified ?? null,
    top10HoldersPct: token.top10HoldersPct ?? null,
    isNsfw: token.isNsfw ?? null,
    launchpadDetails: token.launchpadDetails ?? null,
    isBondingCurve: token.isBondingCurve ?? false,
  };

  const bullets = await generateConciseBullets(baseMetrics);

  return {
    token,
    analysis: {
      ...baseMetrics,
      bullets,
    },
  };
}
