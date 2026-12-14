import { CANONICAL_BY_SYMBOL, CANONICAL_SOLANA_TOKENS } from '@/lib/constants/tokens';
import { sanitizeImageUrl, sanitizeTokenLabel } from '@/lib/security/sanitize';
import { extractDroppedTokenTriggers } from '@/lib/tokens/mentions';
import { getSolanaTokenByMint, searchSolanaTokens } from '@/services/coingecko';
import { isVerifiedSplMint } from '@/services/solana';
import type { LaunchpadDetails } from '@/types';

export interface MessageTokenRef {
  mint: string;
  symbol: string;
  name: string;
  logoUrl?: string | null;
  coingeckoId?: string | null;
  priceUsd?: number | null;
  change24h?: number | null;
  marketCapUsd?: number | null;
  fdvUsd?: number | null;
  volume24hUsd?: number | null;
  liquidityUsd?: number | null;
  gtScore?: number | null;
  gtVerified?: boolean | null;
  top10HoldersPct?: number | null;
  isNsfw?: boolean | null;
  isBondingCurve?: boolean;
  launchpadDetails?: LaunchpadDetails | null;
  triggerType?: 'symbol' | 'ca';
}

function toMessageTokenRef(
  snap: {
    mint: string;
    symbol: string;
    name: string;
    logoUrl?: string | null;
    coingeckoId?: string | null;
    priceUsd?: number | null;
    change24h?: number | null;
    marketCapUsd?: number | null;
    fdvUsd?: number | null;
    volume24hUsd?: number | null;
    liquidityUsd?: number | null;
    gtScore?: number | null;
    gtVerified?: boolean | null;
    top10HoldersPct?: number | null;
    isNsfw?: boolean | null;
    isBondingCurve?: boolean;
    launchpadDetails?: LaunchpadDetails | null;
  },
  triggerType: 'symbol' | 'ca'
): MessageTokenRef {
  return {
    mint: snap.mint,
    symbol: sanitizeTokenLabel(snap.symbol, 16) || snap.mint.slice(0, 4).toUpperCase(),
    name: sanitizeTokenLabel(snap.name, 48) || 'Solana Token',
    logoUrl: snap.isNsfw === true ? null : sanitizeImageUrl(snap.logoUrl),
    coingeckoId: snap.coingeckoId ?? null,
    priceUsd: snap.priceUsd ?? null,
    change24h: snap.change24h ?? null,
    marketCapUsd: snap.marketCapUsd ?? null,
    fdvUsd: snap.fdvUsd ?? null,
    volume24hUsd: snap.volume24hUsd ?? null,
    liquidityUsd: snap.liquidityUsd ?? null,
    gtScore: snap.gtScore ?? null,
    gtVerified: snap.gtVerified ?? null,
    top10HoldersPct: snap.top10HoldersPct ?? null,
    isNsfw: snap.isNsfw ?? null,
    isBondingCurve: snap.isBondingCurve ?? false,
    launchpadDetails: snap.launchpadDetails ?? null,
    triggerType,
  };
}

/**
 * Extracts explicit $TICKER cashtags, standalone dropped symbols (e.g. PEPE),
 * and valid Solana mint addresses from a message, verifying that pasted Base58
 * strings resolve as real SPL/Token-2022 mints (never user wallet addresses).
 */
export async function extractAndResolveMessageTokens(
  content: string
): Promise<MessageTokenRef[]> {
  const { symbols, mints } = extractDroppedTokenTriggers(content);
  if (symbols.length === 0 && mints.length === 0) return [];

  const resolved = new Map<string, MessageTokenRef>();

  for (const mint of mints.slice(0, 5)) {
    const canon = CANONICAL_SOLANA_TOKENS[mint];
    if (canon) {
      const snap = await getSolanaTokenByMint(canon.mint).catch(() => null);
      resolved.set(
        mint,
        toMessageTokenRef(
          snap || {
            mint: canon.mint,
            symbol: canon.symbol,
            name: canon.name,
            logoUrl: canon.logoUrl,
            coingeckoId: canon.coingeckoId,
          },
          'ca'
        )
      );
      continue;
    }

    const snap = await getSolanaTokenByMint(mint).catch(() => null);
    if (snap) {
      resolved.set(snap.mint, toMessageTokenRef(snap, 'ca'));
      continue;
    }

    // Verify on-chain that it is a real SPL / Token-2022 mint (never a user wallet)
    const mintCheck = await isVerifiedSplMint(mint);
    if (mintCheck.isMint) {
      resolved.set(
        mint,
        toMessageTokenRef(
          {
            mint,
            symbol: mint.slice(0, 4).toUpperCase(),
            name: 'Solana Token',
            priceUsd: null,
            change24h: null,
          },
          'ca'
        )
      );
    }
  }

  for (const symbol of symbols.slice(0, 5)) {
    const canon = CANONICAL_BY_SYMBOL[symbol.toUpperCase()];
    if (canon) {
      const snap = await getSolanaTokenByMint(canon.mint).catch(() => null);
      resolved.set(
        canon.mint,
        toMessageTokenRef(
          snap || {
            mint: canon.mint,
            symbol: canon.symbol,
            name: canon.name,
            logoUrl: canon.logoUrl,
            coingeckoId: canon.coingeckoId,
          },
          'symbol'
        )
      );
      continue;
    }
    const matches = await searchSolanaTokens(symbol).catch(() => []);
    const exact =
      matches.find((m) => m.symbol.toUpperCase() === symbol.toUpperCase()) ||
      matches[0];
    if (exact) {
      resolved.set(exact.mint, toMessageTokenRef(exact, 'symbol'));
    }
  }

  return Array.from(resolved.values());
}
