import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import {
  evaluateTokenSafety,
  extractOrderPriceImpactPct,
  getJupiterOrder,
  getJupiterTokenSafety,
  isGaslessSwapEligible,
  mapJupiterOrderErrorCode,
} from '@/services/jupiter';

const swapOrderSchema = z.object({
  inputMint: solanaAddressSchema,
  outputMint: solanaAddressSchema,
  amount: z.union([
    z
      .string()
      .trim()
      .regex(/^[1-9][0-9]*$/, 'Amount must be a positive base-unit integer'),
    z.number().int().positive('Amount must be a positive base-unit integer'),
  ]),
  taker: solanaAddressSchema.optional(),
});

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`swap_order:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many swap quote requests. Please slow down.' },
        { status: 429 }
      );
    }

    if (!wallet) {
      return NextResponse.json(
        { error: 'Embedded Solana wallet not found' },
        { status: 404 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = swapOrderSchema.parse(rawBody);

    if (body.taker && body.taker !== wallet.public_address) {
      return NextResponse.json(
        { error: 'Taker address must match your embedded Solana wallet' },
        { status: 403 }
      );
    }

    if (body.inputMint === body.outputMint) {
      return NextResponse.json(
        { error: 'Input and output tokens must be different' },
        { status: 400 }
      );
    }

    const amountRaw = String(body.amount);
    const takerAddress = wallet.public_address;

    const [order, rawSafety] = await Promise.all([
      getJupiterOrder({
        inputMint: body.inputMint,
        outputMint: body.outputMint,
        amountRaw,
        taker: takerAddress,
      }),
      getJupiterTokenSafety(body.outputMint),
    ]);

    const priceImpactPct = extractOrderPriceImpactPct(order);
    const tokenSafety = evaluateTokenSafety(
      rawSafety
        ? {
            mint: rawSafety.mint,
            isVerified: rawSafety.isVerified,
            organicScore: rawSafety.organicScore,
            audit: rawSafety.audit,
          }
        : null,
      priceImpactPct,
      body.outputMint
    );

    const hasTransaction = Boolean(order.transaction);
    const isGasless = isGaslessSwapEligible({ order, takerAddress });
    const mappedError = !hasTransaction
      ? mapJupiterOrderErrorCode(
          order.errorCode,
          order.errorMessage || order.error
        )
      : null;

    return NextResponse.json({
      order,
      hasTransaction,
      isGasless,
      mappedError,
      tokenSafety,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to fetch swap order');
  }
}
