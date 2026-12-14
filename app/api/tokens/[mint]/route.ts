import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import { getSolanaTokenByMint } from '@/services/coingecko';
import { isVerifiedSplMint } from '@/services/solana';

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`token_detail:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many token detail requests. Please slow down.' },
        { status: 429 }
      );
    }

    const { mint } = await context.params;
    const cleanMint = solanaAddressSchema.parse(
      decodeURIComponent(mint || '')
    );

    const token = await getSolanaTokenByMint(cleanMint);
    if (token) {
      return NextResponse.json({ token });
    }

    // Fallback: verify on-chain that it is a real SPL/Token-2022 mint (never a user wallet)
    const mintCheck = await isVerifiedSplMint(cleanMint);
    if (!mintCheck.isMint) {
      return NextResponse.json(
        { error: 'Address is not a verified Solana token mint' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      token: {
        mint: cleanMint,
        symbol: cleanMint.slice(0, 4).toUpperCase(),
        name: 'Solana Token',
        logoUrl: null,
        coingeckoId: null,
        network: 'solana',
        decimals: mintCheck.decimals,
        priceUsd: null,
        change24h: null,
        marketCapUsd: null,
        volume24hUsd: null,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to fetch token');
  }
}
