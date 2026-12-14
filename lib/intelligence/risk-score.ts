import { CANONICAL_SOLANA_TOKENS } from '@/lib/constants/tokens';
import { formatCompactUsd } from '@/lib/format';
import { buildEvidenceMeta } from '@/lib/intelligence/evidence';
import type {
  MintSecurityInfo,
  RiskAssessment,
  RiskFactor,
  RiskTier,
  TokenSnapshot,
} from '@/types';

export interface RiskScoringInput {
  snapshot: TokenSnapshot;
  security: MintSecurityInfo;
  buys24h?: number | null;
  sells24h?: number | null;
  retrievedAt?: string;
}

export function computeRulesBasedRiskAssessment(
  input: RiskScoringInput
): RiskAssessment {
  const now = input.retrievedAt || new Date().toISOString();
  const { snapshot, security } = input;
  const isCanonical = Boolean(CANONICAL_SOLANA_TOKENS[snapshot.mint]);
  const factors: RiskFactor[] = [];
  let score = 70;

  // 1. GT Verification
  if (snapshot.gtVerified === true) {
    score += 10;
    factors.push({
      id: 'gt_verified',
      label: 'GeckoTerminal Verification',
      status: 'pass',
      detail: 'Token metadata is verified on GeckoTerminal.',
      impact: 10,
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
    });
  } else if (snapshot.gtVerified === false) {
    score -= 8;
    factors.push({
      id: 'gt_verified',
      label: 'GeckoTerminal Verification',
      status: 'warn',
      detail: 'Token is not verified on GeckoTerminal.',
      impact: -8,
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
    });
  } else {
    factors.push({
      id: 'gt_verified',
      label: 'GeckoTerminal Verification',
      status: 'unknown',
      detail: 'Verification flag unavailable from CoinGecko.',
      impact: 0,
      evidence: buildEvidenceMeta(
        'unavailable',
        'CoinGecko Pro Onchain API',
        'low',
        now,
        'gt_verified field not returned for this token'
      ),
    });
  }

  // 2. GT Score
  if (typeof snapshot.gtScore === 'number' && Number.isFinite(snapshot.gtScore)) {
    const gts = snapshot.gtScore;
    if (gts >= 75) {
      score += 8;
      factors.push({
        id: 'gt_score',
        label: 'GT Score',
        status: 'pass',
        detail: `GT Score is ${gts.toFixed(1)}/100 (strong composite rating).`,
        impact: 8,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else if (gts >= 50) {
      score += 2;
      factors.push({
        id: 'gt_score',
        label: 'GT Score',
        status: 'warn',
        detail: `GT Score is ${gts.toFixed(1)}/100 (moderate rating).`,
        impact: 2,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else {
      score -= 12;
      factors.push({
        id: 'gt_score',
        label: 'GT Score',
        status: 'fail',
        detail: `GT Score is low (${gts.toFixed(1)}/100).`,
        impact: -12,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    }
  } else {
    factors.push({
      id: 'gt_score',
      label: 'GT Score',
      status: 'unknown',
      detail: 'GT Score unavailable for this token.',
      impact: 0,
      evidence: buildEvidenceMeta(
        'unavailable',
        'CoinGecko Pro Onchain API',
        'low',
        now,
        'gt_score not provided'
      ),
    });
  }

  // 3. Top 10 Holder Concentration
  if (typeof snapshot.top10HoldersPct === 'number' && Number.isFinite(snapshot.top10HoldersPct)) {
    const pct = snapshot.top10HoldersPct;
    if (pct > 60) {
      score -= 22;
      factors.push({
        id: 'top10_holders',
        label: 'Top 10 Concentration',
        status: 'fail',
        detail: `Top 10 holders control ${pct.toFixed(1)}% of supply (high concentration).`,
        impact: -22,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else if (pct > 40) {
      score -= 12;
      factors.push({
        id: 'top10_holders',
        label: 'Top 10 Concentration',
        status: 'warn',
        detail: `Top 10 holders control ${pct.toFixed(1)}% of supply (elevated concentration).`,
        impact: -12,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else {
      score += 6;
      factors.push({
        id: 'top10_holders',
        label: 'Top 10 Concentration',
        status: 'pass',
        detail: `Top 10 holders hold ${pct.toFixed(1)}% of supply.`,
        impact: 6,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    }
  } else {
    factors.push({
      id: 'top10_holders',
      label: 'Top 10 Concentration',
      status: 'unknown',
      detail: 'Top 10 holder percentage unavailable.',
      impact: 0,
      evidence: buildEvidenceMeta(
        'unavailable',
        'CoinGecko Pro Onchain API',
        'low',
        now,
        'Holder distribution not returned'
      ),
    });
  }

  // 4. Liquidity Depth
  if (typeof snapshot.liquidityUsd === 'number' && Number.isFinite(snapshot.liquidityUsd)) {
    const liq = snapshot.liquidityUsd;
    if (liq >= 250_000) {
      score += 8;
      factors.push({
        id: 'liquidity_depth',
        label: 'DEX Liquidity Depth',
        status: 'pass',
        detail: `${formatCompactUsd(liq)} in tracked DEX liquidity.`,
        impact: 8,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else if (liq >= 50_000) {
      score += 2;
      factors.push({
        id: 'liquidity_depth',
        label: 'DEX Liquidity Depth',
        status: 'pass',
        detail: `${formatCompactUsd(liq)} in tracked DEX liquidity.`,
        impact: 2,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else if (liq >= 10_000) {
      score -= 10;
      factors.push({
        id: 'liquidity_depth',
        label: 'DEX Liquidity Depth',
        status: 'warn',
        detail: `Thin DEX liquidity (${formatCompactUsd(liq)}). Higher slippage risk.`,
        impact: -10,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    } else {
      score -= 22;
      factors.push({
        id: 'liquidity_depth',
        label: 'DEX Liquidity Depth',
        status: 'fail',
        detail: `Very low DEX liquidity (${formatCompactUsd(liq)}).`,
        impact: -22,
        evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
      });
    }
  } else {
    factors.push({
      id: 'liquidity_depth',
      label: 'DEX Liquidity Depth',
      status: 'unknown',
      detail: 'DEX liquidity figure unavailable.',
      impact: 0,
      evidence: buildEvidenceMeta(
        'unavailable',
        'CoinGecko Pro Onchain API',
        'low',
        now,
        'total_reserve_in_usd not returned'
      ),
    });
  }

  // 5. Mint & Freeze Authority (Solana RPC)
  if (security.isMintAccount === true) {
    if (isCanonical) {
      factors.push({
        id: 'authorities',
        label: 'Mint & Freeze Authority',
        status: 'pass',
        detail: 'Canonical Solana asset; standard issuer/protocol configuration.',
        impact: 0,
        evidence: security.evidence,
      });
    } else {
      if (security.mintAuthority) {
        score -= 15;
        factors.push({
          id: 'mint_authority',
          label: 'Mint Authority',
          status: 'fail',
          detail: 'Mint authority is active — issuer can mint additional supply.',
          impact: -15,
          evidence: security.evidence,
        });
      } else {
        score += 4;
        factors.push({
          id: 'mint_authority',
          label: 'Mint Authority',
          status: 'pass',
          detail: 'Mint authority is renounced (fixed supply).',
          impact: 4,
          evidence: security.evidence,
        });
      }

      if (security.freezeAuthority) {
        score -= 10;
        factors.push({
          id: 'freeze_authority',
          label: 'Freeze Authority',
          status: 'warn',
          detail: 'Freeze authority is active — token accounts can be frozen.',
          impact: -10,
          evidence: security.evidence,
        });
      } else {
        score += 4;
        factors.push({
          id: 'freeze_authority',
          label: 'Freeze Authority',
          status: 'pass',
          detail: 'Freeze authority is disabled.',
          impact: 4,
          evidence: security.evidence,
        });
      }
    }
  } else {
    factors.push({
      id: 'authorities',
      label: 'Mint & Freeze Authority',
      status: 'unknown',
      detail: 'On-chain mint authority state could not be verified.',
      impact: 0,
      evidence: security.evidence,
    });
  }

  // 6. Bonding Curve / Launchpad Status
  const isUngraduated =
    Boolean(snapshot.isBondingCurve) ||
    snapshot.launchpadDetails?.completed === false ||
    (typeof snapshot.launchpadDetails?.graduationPercentage === 'number' &&
      snapshot.launchpadDetails.graduationPercentage < 100 &&
      snapshot.launchpadDetails.completed !== true);

  if (isUngraduated) {
    score -= 10;
    const pct = snapshot.launchpadDetails?.graduationPercentage;
    factors.push({
      id: 'bonding_curve',
      label: 'Launchpad Bonding Curve',
      status: 'warn',
      detail:
        typeof pct === 'number'
          ? `Ungraduated bonding curve (${Math.round(pct)}% bonded); higher volatility.`
          : 'Ungraduated launchpad token; higher volatility.',
      impact: -10,
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
    });
  }

  // 7. 24h Buy/Sell Pressure
  if (
    typeof input.buys24h === 'number' &&
    typeof input.sells24h === 'number' &&
    input.buys24h + input.sells24h >= 20
  ) {
    const total = input.buys24h + input.sells24h;
    const buyPct = (input.buys24h / total) * 100;
    if (buyPct < 25) {
      score -= 8;
      factors.push({
        id: 'buy_sell_pressure',
        label: '24h Order Flow',
        status: 'warn',
        detail: `Heavy sell skew (${buyPct.toFixed(0)}% buys across ${total} trades).`,
        impact: -8,
        evidence: buildEvidenceMeta('inferred_pattern', 'Rita Rules Engine (Pool Trades)', 'medium', now),
      });
    }
  }

  // 8. NSFW Flag
  if (snapshot.isNsfw === true) {
    score -= 15;
    factors.push({
      id: 'nsfw_flag',
      label: 'Content / Safety Flag',
      status: 'fail',
      detail: 'Flagged as NSFW / sensitive by CoinGecko.',
      impact: -15,
      evidence: buildEvidenceMeta('verified_fact', 'CoinGecko Pro Onchain API', 'high', now),
    });
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const tier: RiskTier =
    clampedScore >= 70 ? 'Healthy' : clampedScore >= 40 ? 'Watch' : 'Risk';

  const summary =
    tier === 'Healthy'
      ? 'Strong on-chain and market signals with no major structural red flags detected.'
      : tier === 'Watch'
      ? 'Mixed signals detected — review holder concentration, liquidity depth, or authorities before trading.'
      : 'Elevated structural risk flags detected — inspect security, authorities, and liquidity carefully.';

  return {
    score: clampedScore,
    tier,
    summary,
    factors,
    evidence: buildEvidenceMeta(
      'inferred_pattern',
      'Rita Rules Engine',
      'medium',
      now,
      'Score is rules-based from available CoinGecko Pro and Solana RPC signals.'
    ),
  };
}
