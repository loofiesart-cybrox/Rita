import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaSignatureSchema, uuidSchema } from '@/lib/validation';
import { verifyAndRecordTransaction } from '@/services/transactions/verify';

const verifyTxSchema = z.object({
  transactionId: uuidSchema,
  signature: solanaSignatureSchema.optional(),
  signedTransactionBase64: z.string().trim().min(16).max(8192).optional(),
  requestId: z.string().trim().min(1).max(128).optional(),
  rejected: z.boolean().optional(),
  errorMessage: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`tx_verify:${profile.id}`, 90, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many verification requests. Please slow down.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = verifyTxSchema.parse(rawBody);

    const result = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: body.transactionId,
      signature: body.signature,
      signedTransactionBase64: body.signedTransactionBase64,
      requestId: body.requestId,
      rejected: body.rejected,
      errorMessage: body.errorMessage,
    });

    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (err) {
    return toSafeErrorResponse(err, 'Verification failed');
  }
}
