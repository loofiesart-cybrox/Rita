import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { uuidSchema } from '@/lib/validation';
import {
  executeJupiterOrder,
  mapJupiterExecuteErrorCode,
} from '@/services/jupiter';
import { getExplorerUrl, verifySolanaTransactionOnChain } from '@/services/solana';
import { verifyAndRecordTransaction } from '@/services/transactions/verify';

const swapExecuteSchema = z.object({
  signedTransaction: z.string().trim().min(16).max(16384),
  requestId: z.string().trim().min(1).max(128),
  transactionId: uuidSchema.optional(),
});

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`swap_execute:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many swap execution requests. Please slow down.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = swapExecuteSchema.parse(rawBody);

    if (body.transactionId) {
      const result = await verifyAndRecordTransaction({
        profile,
        wallet,
        transactionId: body.transactionId,
        signedTransactionBase64: body.signedTransaction,
        requestId: body.requestId,
      });
      return NextResponse.json(result.body, { status: result.httpStatus });
    }

    const exec = await executeJupiterOrder({
      signedTransactionBase64: body.signedTransaction,
      requestId: body.requestId,
    });

    if (exec.timedOut) {
      return NextResponse.json({
        status: 'pending',
        code: exec.code,
        expired: false,
        timedOut: true,
        errorMessage: null,
        executeResponse: exec,
      });
    }

    const signature = exec.signature?.trim() || '';
    const execStatus = (exec.status || '').toLowerCase();

    if (execStatus === 'success' && exec.code === 0 && signature) {
      return NextResponse.json({
        status: 'confirmed',
        code: 0,
        expired: false,
        signature,
        explorerUrl: getExplorerUrl(signature),
        errorMessage: null,
        executeResponse: exec,
      });
    }

    if (execStatus === 'failed' || exec.code !== 0 || !signature) {
      const mapped = mapJupiterExecuteErrorCode(exec.code, exec.error);
      return NextResponse.json({
        status: mapped.expired ? 'expired' : 'failed',
        code: exec.code,
        expired: mapped.expired,
        signature: signature || undefined,
        explorerUrl: signature ? getExplorerUrl(signature) : undefined,
        errorMessage: mapped.expired
          ? mapped.message
          : exec.error?.trim() || mapped.message,
        executeResponse: exec,
      });
    }

    const onChain = await verifySolanaTransactionOnChain(
      signature,
      wallet?.public_address,
      { maxAttempts: 2, pollIntervalMs: 1500 }
    ).catch(() => ({ status: 'pending' as const, errorMessage: null }));

    return NextResponse.json({
      status:
        onChain.status === 'failed'
          ? 'failed'
          : onChain.status === 'confirmed'
          ? 'confirmed'
          : 'pending',
      code: 0,
      expired: false,
      signature,
      explorerUrl: getExplorerUrl(signature),
      errorMessage: onChain.errorMessage,
      executeResponse: exec,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Swap execution failed');
  }
}
