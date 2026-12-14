import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { sanitizeChatMessage } from '@/lib/security/sanitize';
import {
  positiveFiniteAmountSchema,
  solanaAddressSchema,
  usernameSchema,
  uuidSchema,
} from '@/lib/validation';
import { broadcastRealtimeEvent } from '@/services/messaging/realtime';
import {
  prepareBuyTokenAction,
  prepareSellTokenAction,
  prepareTransferAction,
} from '@/services/transactions/prepare';

const prepareTxSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('buy'),
    conversationId: uuidSchema.nullable().optional(),
    postPreviewToChat: z.boolean().optional(),
    mintAddress: solanaAddressSchema,
    amount: positiveFiniteAmountSchema,
    amountUnit: z.enum(['usd', 'sol', 'usdc']).default('usd'),
    inputMint: solanaAddressSchema.optional(),
  }),
  z
    .object({
      action: z.literal('sell'),
      conversationId: uuidSchema.nullable().optional(),
      postPreviewToChat: z.boolean().optional(),
      mintAddress: solanaAddressSchema,
      amount: positiveFiniteAmountSchema.optional(),
      percentage: z
        .number()
        .finite()
        .positive('Sell percentage must be between 1 and 100')
        .max(100, 'Sell percentage must be between 1 and 100')
        .optional(),
      outputMint: solanaAddressSchema.optional(),
    })
    .refine(
      (d) => d.amount !== undefined || d.percentage !== undefined,
      'Specify either amount or percentage to sell'
    ),
  z
    .object({
      action: z.literal('p2p_transfer'),
      conversationId: uuidSchema.nullable().optional(),
      postPreviewToChat: z.boolean().optional(),
      mintAddress: solanaAddressSchema.default(NATIVE_SOL_MINT),
      amount: positiveFiniteAmountSchema,
      recipientUsername: usernameSchema,
    })
    .strict()
    .refine(
      (d) => d.mintAddress === NATIVE_SOL_MINT,
      'P2P transfers only support native SOL'
    ),
  z.object({
    action: z.literal('withdrawal'),
    conversationId: uuidSchema.nullable().optional(),
    postPreviewToChat: z.boolean().optional(),
    mintAddress: solanaAddressSchema,
    amount: positiveFiniteAmountSchema,
    destinationAddress: solanaAddressSchema,
  }),
]);

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`tx_prepare:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many transaction quote requests. Please slow down.' },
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
    const body = prepareTxSchema.parse(rawBody);
    const conversationId = body.conversationId ?? null;

    const supabase = getSupabaseAdmin();
    if (conversationId) {
      const { data: membership } = await supabase
        .from('conversation_members')
        .select('id')
        .eq('conversation_id', conversationId)
        .eq('user_id', profile.id)
        .maybeSingle();
      if (!membership) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    let preview;
    if (body.action === 'buy') {
      preview = await prepareBuyTokenAction({
        profile,
        wallet,
        conversationId,
        mintAddress: body.mintAddress,
        amount: body.amount,
        amountUnit: body.amountUnit,
        inputMint: body.inputMint,
      });
    } else if (body.action === 'sell') {
      preview = await prepareSellTokenAction({
        profile,
        wallet,
        conversationId,
        mintAddress: body.mintAddress,
        amount: body.amount,
        percentage: body.percentage,
        outputMint: body.outputMint,
      });
    } else if (body.action === 'p2p_transfer') {
      preview = await prepareTransferAction({
        profile,
        wallet,
        conversationId,
        transferKind: 'p2p_transfer',
        mint: body.mintAddress,
        amount: body.amount,
        recipientUsername: body.recipientUsername,
      });
    } else {
      preview = await prepareTransferAction({
        profile,
        wallet,
        conversationId: null,
        transferKind: 'withdrawal',
        mint: body.mintAddress,
        amount: body.amount,
        destinationAddress: body.destinationAddress,
      });
    }

    let chatMessage = null;
    if (body.postPreviewToChat && conversationId) {
      const visibleTo = profile.id;
      const summaryText =
        preview.kind === 'swap_preview'
          ? `Prepared ${preview.action}: ${preview.inputAmountUi} ${preview.inputSymbol} → ~${preview.expectedOutputUi} ${preview.outputSymbol}`
          : `Prepared transfer: ${preview.amountUi} ${preview.symbol} to @${preview.recipientUsername}`;

      const { data: msg } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: null,
          message_type: 'tx_preview',
          content: summaryText,
          metadata: preview,
          visible_to_user_id: visibleTo,
        })
        .select(
          'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at'
        )
        .single();

      if (msg) {
        chatMessage = sanitizeChatMessage({ ...msg, sender: null });
        await broadcastRealtimeEvent(`user:${profile.id}`, 'private_message', {
          message: chatMessage,
        });
      }
    }

    return NextResponse.json({ preview, message: chatMessage });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to prepare transaction', 400);
  }
}
