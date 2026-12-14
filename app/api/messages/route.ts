import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  SafeDomainError,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import {
  getSupabaseAdmin,
  isMissingColumnError,
} from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import {
  sanitizeChatMessage,
  sanitizeImageUrl,
  sanitizeTokenLabel,
} from '@/lib/security/sanitize';
import {
  containsRitaMention,
  isRitaBalanceCommand,
} from '@/lib/tokens/mentions';
import { solanaAddressSchema, uuidSchema } from '@/lib/validation';
import { runRitaAgent } from '@/services/ai';
import { broadcastRealtimeEvent } from '@/services/messaging/realtime';
import { extractAndResolveMessageTokens } from '@/services/tokens/extract';
import type { MessageMetadata, MessageType } from '@/types';

const MESSAGE_SELECT = `
  id, conversation_id, sender_id, message_type, content, metadata,
  visible_to_user_id, reply_to_message_id, created_at,
  sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_color, avatar_url, biography)
`;
const MESSAGE_CORE_SELECT = `
  id, conversation_id, sender_id, message_type, content, metadata,
  visible_to_user_id, reply_to_message_id, created_at,
  sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_color, biography)
`;

const tokenShareSnapshotSchema = z.object({
  mint: solanaAddressSchema,
  symbol: z.string().trim().min(1).max(16),
  name: z.string().trim().min(1).max(48),
  logoUrl: z.string().nullable().optional(),
  coingeckoId: z.string().max(64).nullable().optional(),
  network: z.literal('solana').default('solana'),
  decimals: z.number().int().min(0).max(18).nullable().optional(),
  priceUsd: z.number().finite().nullable().optional(),
  change24h: z.number().finite().nullable().optional(),
  change7d: z.number().finite().nullable().optional(),
  marketCapUsd: z.number().finite().nullable().optional(),
  fdvUsd: z.number().finite().nullable().optional(),
  volume24hUsd: z.number().finite().nullable().optional(),
  liquidityUsd: z.number().finite().nullable().optional(),
  gtScore: z.number().finite().nullable().optional(),
  gtVerified: z.boolean().nullable().optional(),
  top10HoldersPct: z.number().finite().nullable().optional(),
  isNsfw: z.boolean().nullable().optional(),
  isBondingCurve: z.boolean().optional(),
  lastUpdated: z.string().max(64).optional(),
});

const CHAT_MEDIA_BUCKET = 'chat-media';
const SIGNED_URL_TTL_SECONDS = 3600;
const CHAT_MEDIA_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

const chatAttachmentSchema = z.object({
  path: z.string().trim().regex(CHAT_MEDIA_PATH_REGEX, 'Invalid attachment path'),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  width: z.number().int().min(1).max(4096).nullable().optional(),
  height: z.number().int().min(1).max(4096).nullable().optional(),
});

const postMessageSchema = z.object({
  conversationId: uuidSchema,
  messageType: z.enum(['text', 'token_share']).default('text'),
  content: z
    .string()
    .trim()
    .max(1000, 'Message cannot exceed 1,000 characters')
    .default(''),
  metadata: z
    .object({
      kind: z.literal('token_share').optional(),
      token: tokenShareSnapshotSchema.optional(),
      attachment: chatAttachmentSchema.optional(),
    })
    .optional(),
  replyToMessageId: uuidSchema.nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`messages_get:${profile.id}`, 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many message fetches. Please slow down.' },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const conversationId = uuidSchema.parse(
      searchParams.get('conversationId') || ''
    );

    const supabase = getSupabaseAdmin();
    const { data: membership } = await supabase
      .from('conversation_members')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('user_id', profile.id)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let { data: messages, error } = await supabase
      .from('messages')
      .select(MESSAGE_SELECT)
      .eq('conversation_id', conversationId)
      .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
      .order('created_at', { ascending: true })
      .limit(150);

    if (isMissingColumnError(error, 'avatar_url')) {
      const fallback = await supabase
        .from('messages')
        .select(MESSAGE_CORE_SELECT)
        .eq('conversation_id', conversationId)
        .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
        .order('created_at', { ascending: true })
        .limit(150);
      messages = (fallback.data || []) as typeof messages;
      error = fallback.error;
    }

    if (error) {
      console.error('Messages fetch failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to fetch messages' },
        { status: 500 }
      );
    }

    const rawMessages = messages || [];
    const attachmentPaths = Array.from(
      new Set(
        rawMessages
          .map((m) => {
            const att = (m.metadata as { attachment?: { path?: string } } | null)
              ?.attachment;
            return att?.path &&
              typeof att.path === 'string' &&
              att.path.startsWith(`${conversationId}/`) &&
              CHAT_MEDIA_PATH_REGEX.test(att.path)
              ? att.path
              : null;
          })
          .filter((p): p is string => Boolean(p))
      )
    );

    const signedUrlByPath = new Map<string, string>();
    if (attachmentPaths.length > 0) {
      const { data: signedList } = await supabase.storage
        .from(CHAT_MEDIA_BUCKET)
        .createSignedUrls(attachmentPaths, SIGNED_URL_TTL_SECONDS)
        .catch(() => ({ data: null }));

      for (const entry of signedList || []) {
        if (entry.path && entry.signedUrl) {
          signedUrlByPath.set(entry.path, entry.signedUrl);
        }
      }
    }

    const byId = new Map(rawMessages.map((m) => [m.id, m]));
    const enriched = rawMessages.map((m) => {
      const replyTarget = m.reply_to_message_id
        ? byId.get(m.reply_to_message_id)
        : null;
      const senderObj = Array.isArray(replyTarget?.sender)
        ? replyTarget?.sender[0]
        : replyTarget?.sender;

      const metaObj = (m.metadata || {}) as Record<string, unknown>;
      const rawAtt = metaObj.attachment as
        | {
            path?: string;
            mime_type?: string;
            width?: number | null;
            height?: number | null;
          }
        | undefined;

      const hydratedMetadata =
        rawAtt?.path && signedUrlByPath.has(rawAtt.path)
          ? {
              ...metaObj,
              attachment: {
                ...rawAtt,
                signed_url: signedUrlByPath.get(rawAtt.path) || null,
              },
            }
          : metaObj;

      return sanitizeChatMessage({
        ...m,
        metadata: hydratedMetadata,
        sender: Array.isArray(m.sender) ? m.sender[0] || null : m.sender,
        reply_to: replyTarget
          ? {
              id: replyTarget.id,
              content: replyTarget.content,
              sender_username: senderObj?.username || null,
            }
          : null,
      });
    });

    await supabase
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('id', membership.id);

    return NextResponse.json({ messages: enriched });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to fetch messages');
  }
}

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const msgRate = checkRateLimit(`messages_post:${profile.id}`, 60, 60_000);
    if (!msgRate.allowed) {
      return NextResponse.json(
        { error: 'You are sending messages too quickly. Please pause briefly.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = postMessageSchema.parse(rawBody);
    const { conversationId, content } = body;
    const messageType: MessageType = body.messageType;

    const attachment = body.metadata?.attachment;
    if (!content && !attachment && messageType === 'text') {
      throw new SafeDomainError('Message cannot be empty', 400);
    }
    if (messageType === 'token_share' && !body.metadata?.token) {
      throw new SafeDomainError('Token metadata is required for token shares', 400);
    }
    if (attachment && !attachment.path.startsWith(`${conversationId}/`)) {
      return NextResponse.json(
        { error: 'Attachment does not belong to this conversation' },
        { status: 403 }
      );
    }

    const supabase = getSupabaseAdmin();
    const [{ data: membership }, { data: conversation }] = await Promise.all([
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

    if (!membership || !conversation) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Never store or broadcast @Rita balance prompts/results in shared chat history
    if (messageType === 'text' && isRitaBalanceCommand(content)) {
      const rate = checkRateLimit(`agent:${profile.id}`, 20, 60_000);
      if (!rate.allowed) {
        return NextResponse.json(
          { error: 'Too many @Rita requests in a short window. Please wait a moment.' },
          { status: 429 }
        );
      }

      const ritaResult = await runRitaAgent({
        prompt: content,
        conversationId,
        conversationType: conversation.type,
        recentMessages: [],
        requester: profile,
        requesterWallet: wallet,
      });

      const meta = (ritaResult.metadata || {}) as { balances?: unknown };
      return NextResponse.json({
        ephemeral: true,
        type: 'private_balance',
        message: null,
        agentMessage: null,
        balance: meta.balances || null,
        replyText: ritaResult.replyText,
      });
    }

    // Verify reply target belongs strictly to this conversation and is visible to sender
    let validatedReplyId: string | null = null;
    if (body.replyToMessageId) {
      const { data: replyMsg } = await supabase
        .from('messages')
        .select('id')
        .eq('id', body.replyToMessageId)
        .eq('conversation_id', conversationId)
        .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
        .maybeSingle();
      validatedReplyId = replyMsg?.id || null;
    }

    const resolvedTokens =
      messageType === 'text' && content
        ? await extractAndResolveMessageTokens(content).catch(() => [])
        : [];

    // Whitelist client metadata strictly; store attachment path metadata (never permanent URLs)
    let finalMetadata: MessageMetadata | Record<string, unknown> = {};
    if (messageType === 'token_share' && body.metadata?.token) {
      const t = body.metadata.token;
      finalMetadata = {
        kind: 'token_share',
        token: {
          mint: t.mint,
          symbol: sanitizeTokenLabel(t.symbol, 16).toUpperCase() || t.mint.slice(0, 4).toUpperCase(),
          name: sanitizeTokenLabel(t.name, 48) || 'Solana Token',
          logoUrl: t.isNsfw === true ? null : sanitizeImageUrl(t.logoUrl),
          coingeckoId: t.coingeckoId ?? null,
          network: 'solana',
          decimals: t.decimals ?? null,
          priceUsd: t.priceUsd ?? null,
          change24h: t.change24h ?? null,
          change7d: t.change7d ?? null,
          marketCapUsd: t.marketCapUsd ?? null,
          fdvUsd: t.fdvUsd ?? null,
          volume24hUsd: t.volume24hUsd ?? null,
          liquidityUsd: t.liquidityUsd ?? null,
          gtScore: t.gtScore ?? null,
          gtVerified: t.gtVerified ?? null,
          top10HoldersPct: t.top10HoldersPct ?? null,
          isNsfw: t.isNsfw ?? null,
          isBondingCurve: t.isBondingCurve ?? false,
          lastUpdated: t.lastUpdated || new Date().toISOString(),
        },
      };
    } else {
      finalMetadata = {
        ...(resolvedTokens.length > 0 ? { tokens: resolvedTokens } : {}),
        ...(attachment
          ? {
              attachment: {
                path: attachment.path,
                mime_type: attachment.mime_type,
                width: attachment.width ?? null,
                height: attachment.height ?? null,
              },
            }
          : {}),
      };
    }

    const messagePayload = {
      conversation_id: conversationId,
      sender_id: profile.id,
      message_type: messageType,
      content:
        content ||
        (messageType === 'token_share' && body.metadata?.token
          ? `Shared $${sanitizeTokenLabel(body.metadata.token.symbol, 16)}`
          : ''),
      metadata: finalMetadata,
      visible_to_user_id: null,
      reply_to_message_id: validatedReplyId,
    };

    let { data: created, error } = await supabase
      .from('messages')
      .insert(messagePayload)
      .select(MESSAGE_SELECT)
      .single();

    if (isMissingColumnError(error, 'avatar_url')) {
      const insertedRes = await supabase
        .from('messages')
        .insert(messagePayload)
        .select(MESSAGE_CORE_SELECT)
        .single();
      if (insertedRes.data) {
        created = insertedRes.data as typeof created;
        error = insertedRes.error;
      } else if (insertedRes.error) {
        error = insertedRes.error;
      }
    }

    if (error || !created) {
      console.error('Message insert failed:', error?.code);
      return NextResponse.json(
        { error: 'Failed to send message' },
        { status: 500 }
      );
    }

    const normalizedCreated = sanitizeChatMessage({
      ...created,
      sender: Array.isArray(created.sender)
        ? created.sender[0] || null
        : created.sender,
    });

    await broadcastRealtimeEvent(`conversation:${conversationId}`, 'new_message', {
      message: normalizedCreated,
    });

    // Return a 1-hour signed URL to the sender in HTTP response without persisting it in DB
    let responseMessage = normalizedCreated;
    if (attachment) {
      const { data: signedData } = await supabase.storage
        .from(CHAT_MEDIA_BUCKET)
        .createSignedUrl(attachment.path, SIGNED_URL_TTL_SECONDS)
        .catch(() => ({ data: null }));
      if (signedData?.signedUrl) {
        responseMessage = {
          ...normalizedCreated,
          metadata: {
            ...((normalizedCreated.metadata || {}) as Record<string, unknown>),
            attachment: {
              ...attachment,
              signed_url: signedData.signedUrl,
            },
          },
        };
      }
    }

    const { data: members } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId);

    for (const m of members || []) {
      if (m.user_id !== profile.id) {
        await broadcastRealtimeEvent(`user:${m.user_id}`, 'conversation_updated', {
          conversationId,
        });
      }
    }

    let agentMessage = null;

    if (messageType === 'text' && content && containsRitaMention(content)) {
      const rate = checkRateLimit(`agent:${profile.id}`, 20, 60_000);
      if (!rate.allowed) {
        return NextResponse.json(
          {
            message: normalizedCreated,
            agentMessage: null,
            rateLimited: true,
            error: 'Too many @Rita requests in a short window. Please wait a moment.',
          },
          { status: 429 }
        );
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
        return {
          senderUsername: s?.username || null,
          content: r.content,
        };
      });

      const ritaResult = await runRitaAgent({
        prompt: content,
        conversationId,
        conversationType: conversation.type,
        recentMessages,
        requester: profile,
        requesterWallet: wallet,
      });

      const ritaMeta = (ritaResult.metadata || {}) as {
        toolUsed?: string;
        balances?: unknown;
      };

      // Never store or broadcast private balance outputs into shared chat history
      if (ritaResult.isEphemeral || ritaMeta.toolUsed === 'get_wallet_balance') {
        return NextResponse.json(
          {
            ephemeral: true,
            type: 'private_balance',
            message: normalizedCreated,
            agentMessage: null,
            balance: ritaMeta.balances || null,
            replyText: ritaResult.replyText,
          },
          { status: 201 }
        );
      }

      const visibleToUserId = ritaResult.isPrivateToRequester
        ? profile.id
        : null;

      const agentPayload = {
        conversation_id: conversationId,
        sender_id: null,
        message_type: ritaResult.messageType,
        content: ritaResult.replyText,
        metadata: ritaResult.metadata,
        visible_to_user_id: visibleToUserId,
        reply_to_message_id: created.id,
      };

      let { data: savedAgent, error: savedAgentError } = await supabase
        .from('messages')
        .insert(agentPayload)
        .select(MESSAGE_SELECT)
        .single();

      if (isMissingColumnError(savedAgentError, 'avatar_url')) {
        const retryAgent = await supabase
          .from('messages')
          .insert(agentPayload)
          .select(MESSAGE_CORE_SELECT)
          .single();
        savedAgent = retryAgent.data
          ? (retryAgent.data as typeof savedAgent)
          : null;
        savedAgentError = retryAgent.error;
      }

      if (savedAgent) {
        agentMessage = sanitizeChatMessage({
          ...savedAgent,
          sender: null,
        });

        if (visibleToUserId) {
          await broadcastRealtimeEvent(
            `user:${visibleToUserId}`,
            'private_message',
            { message: agentMessage }
          );
        } else {
          await broadcastRealtimeEvent(
            `conversation:${conversationId}`,
            'new_message',
            { message: agentMessage }
          );
        }
      }
    }

    return NextResponse.json(
      { message: responseMessage, agentMessage },
      { status: 201 }
    );
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to send message');
  }
}
