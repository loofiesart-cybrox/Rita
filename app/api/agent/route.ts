import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { sanitizeChatMessage } from '@/lib/security/sanitize';
import { chatMessageContentSchema, uuidSchema } from '@/lib/validation';
import { runRitaAgent } from '@/services/ai';
import { broadcastRealtimeEvent } from '@/services/messaging/realtime';

const AGENT_MESSAGE_SELECT =
  'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at';

const agentRequestSchema = z.object({
  conversationId: uuidSchema,
  prompt: chatMessageContentSchema,
});

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`agent:${profile.id}`, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded. Please wait before asking @Rita again.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const { conversationId, prompt } = agentRequestSchema.parse(rawBody);

    const supabase = getSupabaseAdmin();
    const [{ data: membership }, { data: conv }] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('id')
        .eq('conversation_id', conversationId)
        .eq('user_id', profile.id)
        .maybeSingle(),
      supabase
        .from('conversations')
        .select('id, type')
        .eq('id', conversationId)
        .maybeSingle(),
    ]);

    if (!membership || !conv) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: recentRows } = await supabase
      .from('messages')
      .select('content, sender:profiles!messages_sender_id_fkey(username)')
      .eq('conversation_id', conversationId)
      .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
      .order('created_at', { ascending: false })
      .limit(8);

    const recentMessages = (recentRows || []).reverse().map((r) => {
      const s = Array.isArray(r.sender) ? r.sender[0] : r.sender;
      return { senderUsername: s?.username || null, content: r.content };
    });

    const result = await runRitaAgent({
      prompt,
      conversationId,
      conversationType: conv.type,
      recentMessages,
      requester: profile,
      requesterWallet: wallet,
    });

    const resultMeta = (result.metadata || {}) as {
      toolUsed?: string;
      balances?: unknown;
    };

    // Never persist or broadcast private wallet balances into shared chat history
    if (result.isEphemeral || resultMeta.toolUsed === 'get_wallet_balance') {
      return NextResponse.json({
        ephemeral: true,
        type: 'private_balance',
        message: null,
        balance: resultMeta.balances || null,
        replyText: result.replyText,
      });
    }

    const visibleToUserId = result.isPrivateToRequester ? profile.id : null;

    const { data: savedMessage, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: null,
        message_type: result.messageType,
        content: result.replyText,
        metadata: result.metadata,
        visible_to_user_id: visibleToUserId,
      })
      .select(AGENT_MESSAGE_SELECT)
      .single();

    if (error || !savedMessage) {
      console.error('Agent message save failed:', error?.code);
      return NextResponse.json(
        { error: 'Agent request failed' },
        { status: 500 }
      );
    }

    const sanitized = sanitizeChatMessage({ ...savedMessage, sender: null });

    if (visibleToUserId) {
      await broadcastRealtimeEvent(`user:${visibleToUserId}`, 'private_message', {
        message: sanitized,
      });
    } else {
      await broadcastRealtimeEvent(
        `conversation:${conversationId}`,
        'new_message',
        { message: sanitized }
      );
    }

    return NextResponse.json({ message: sanitized });
  } catch (err) {
    return toSafeErrorResponse(err, 'Agent request failed');
  }
}
