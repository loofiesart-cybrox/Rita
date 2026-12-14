import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import { getTokenAutopsyReport } from '@/services/coingecko/research';

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`token_autopsy:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many autopsy requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    const { mint } = await context.params;
    const cleanMint = solanaAddressSchema.parse(
      decodeURIComponent(mint || '')
    );

    const report = await getTokenAutopsyReport(cleanMint);
    if (!report) {
      return NextResponse.json(
        { error: 'Address is not a verified Solana token mint' },
        { status: 404 }
      );
    }

    return NextResponse.json({ report });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to generate token autopsy report');
  }
}
