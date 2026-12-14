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
import { sanitizeChatMessage } from '@/lib/security/sanitize';
import { usernameSchema, uuidSchema } from '@/lib/validation';
import { broadcastRealtimeEvent } from '@/services/messaging/realtime';

const createConversationSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('private').default('private'),
      targetUserId: uuidSchema.optional(),
      targetUsername: usernameSchema.optional(),
    })
    .refine(
      (d) => Boolean(d.targetUserId || d.targetUsername),
      'Target user not found'
    ),
  z.object({
    type: z.literal('group'),
    title: z
      .string()
      .trim()
      .min(1, 'Group title is required')
      .max(60, 'Group title must be 60 characters or fewer'),
    memberUserIds: z.array(uuidSchema).max(50).default([]),
  }),
]);

const patchConversationSchema = z.discriminatedUnion('action', [
  z.object({
    conversationId: uuidSchema,
    action: z.literal('mark_read'),
  }),
  z
    .object({
      conversationId: uuidSchema,
      action: z.literal('add_member'),
      targetUserId: uuidSchema.optional(),
      targetUsername: usernameSchema.optional(),
    })
    .refine(
      (d) => Boolean(d.targetUserId || d.targetUsername),
      'Target user not found'
    ),
  z
    .object({
      conversationId: uuidSchema,
      action: z.literal('remove_member'),
      targetUserId: uuidSchema.optional(),
      targetUsername: usernameSchema.optional(),
    })
    .refine(
      (d) => Boolean(d.targetUserId || d.targetUsername),
      'Target user not found'
    ),
]);

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`conversations_get:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: memberships, error: memError } = await supabase
      .from('conversation_members')
      .select('conversation_id, last_read_at')
      .eq('user_id', profile.id);

    if (memError) {
      console.error('Memberships lookup failed:', memError.code);
      return NextResponse.json(
        { error: 'Failed to load conversations' },
        { status: 500 }
      );
    }

    if (!memberships || memberships.length === 0) {
      return NextResponse.json({ conversations: [] });
    }

    const convIds = memberships.map((m) => m.conversation_id);
    const lastReadByConv = new Map(
      memberships.map((m) => [m.conversation_id, m.last_read_at])
    );

    const [{ data: conversations }, membersRes] = await Promise.all([
      supabase
        .from('conversations')
        .select('*')
        .in('id', convIds)
        .order('created_at', { ascending: false }),
      supabase
        .from('conversation_members')
        .select(
          'id, conversation_id, user_id, role, last_read_at, joined_at, profile:profiles(id, username, display_name, avatar_color, avatar_url, biography)'
        )
        .in('conversation_id', convIds),
    ]);

    let allMembers = membersRes.data;
    if (isMissingColumnError(membersRes.error, 'avatar_url')) {
      const fallback = await supabase
        .from('conversation_members')
        .select(
          'id, conversation_id, user_id, role, last_read_at, joined_at, profile:profiles(id, username, display_name, avatar_color, biography)'
        )
        .in('conversation_id', convIds);
      allMembers = (fallback.data || []) as typeof allMembers;
    }

    const membersByConv = new Map<string, unknown[]>();
    for (const m of allMembers || []) {
      const list = membersByConv.get(m.conversation_id) || [];
      list.push(m);
      membersByConv.set(m.conversation_id, list);
    }

    const summaries = await Promise.all(
      (conversations || []).map(async (conv) => {
        const lastReadAt = lastReadByConv.get(conv.id) || conv.created_at;

        const [lastMsgRes, { count: unreadCount }] = await Promise.all([
          supabase
            .from('messages')
            .select(
              'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at, sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_color, avatar_url, biography)'
            )
            .eq('conversation_id', conv.id)
            .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
            .order('created_at', { ascending: false })
            .limit(1),
          supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', conv.id)
            .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
            .gt('created_at', lastReadAt)
            .or(`sender_id.is.null,sender_id.neq.${profile.id}`),
        ]);

        let lastMsgRows = lastMsgRes.data;
        if (isMissingColumnError(lastMsgRes.error, 'avatar_url')) {
          const fallback = await supabase
            .from('messages')
            .select(
              'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at, sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_color, biography)'
            )
            .eq('conversation_id', conv.id)
            .or(`visible_to_user_id.is.null,visible_to_user_id.eq.${profile.id}`)
            .order('created_at', { ascending: false })
            .limit(1);
          lastMsgRows = (fallback.data || []) as typeof lastMsgRows;
        }

        const rawLast = lastMsgRows?.[0];
        return {
          ...conv,
          members: membersByConv.get(conv.id) || [],
          last_message: rawLast
            ? sanitizeChatMessage({
                ...rawLast,
                sender: Array.isArray(rawLast.sender)
                  ? rawLast.sender[0] || null
                  : rawLast.sender,
              })
            : null,
          unread_count: unreadCount || 0,
        };
      })
    );

    summaries.sort((a, b) => {
      const aTime = a.last_message?.created_at || a.created_at;
      const bTime = b.last_message?.created_at || b.created_at;
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    });

    return NextResponse.json({ conversations: summaries });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load conversations');
  }
}

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`conversations_post:${profile.id}`, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many conversations created. Please wait a moment.' },
        { status: 429 }
      );
    }

    const rawBody = (await req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const body = createConversationSchema.parse({
      ...rawBody,
      type: rawBody.type === 'group' ? 'group' : 'private',
    });

    const supabase = getSupabaseAdmin();

    if (body.type === 'private') {
      let targetId = body.targetUserId;
      if (targetId) {
        const { data: exists } = await supabase
          .from('profiles')
          .select('id')
          .eq('id', targetId)
          .maybeSingle();
        if (!exists) {
          throw new SafeDomainError('Target user not found', 404);
        }
      } else if (body.targetUsername) {
        const { data: targetProfile } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', body.targetUsername)
          .maybeSingle();
        targetId = targetProfile?.id;
      }

      if (!targetId) {
        throw new SafeDomainError('Target user not found', 404);
      }
      if (targetId === profile.id) {
        throw new SafeDomainError(
          'Cannot start a private chat with yourself',
          400
        );
      }

      // Reuse existing 1:1 private conversation if one exists
      const { data: myConvs } = await supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', profile.id);

      const myConvIds = (myConvs || []).map((c) => c.conversation_id);
      if (myConvIds.length > 0) {
        const { data: shared } = await supabase
          .from('conversation_members')
          .select('conversation_id, conversation:conversations!inner(id, type)')
          .eq('user_id', targetId)
          .in('conversation_id', myConvIds);

        const existingPrivate = (shared || []).find((row) => {
          const conv = Array.isArray(row.conversation)
            ? row.conversation[0]
            : row.conversation;
          return conv?.type === 'private';
        });

        if (existingPrivate) {
          return NextResponse.json({
            conversationId: existingPrivate.conversation_id,
            existing: true,
          });
        }
      }

      const { data: conv, error: convError } = await supabase
        .from('conversations')
        .insert({
          type: 'private',
          title: null,
          created_by: profile.id,
        })
        .select('*')
        .single();

      if (convError || !conv) {
        console.error('Private chat creation failed:', convError?.code);
        return NextResponse.json(
          { error: 'Failed to create chat' },
          { status: 500 }
        );
      }

      const { error: memInsertErr } = await supabase
        .from('conversation_members')
        .insert([
          { conversation_id: conv.id, user_id: profile.id, role: 'admin' },
          { conversation_id: conv.id, user_id: targetId, role: 'member' },
        ]);

      if (memInsertErr) {
        console.error('Private chat members insert failed:', memInsertErr.code);
        return NextResponse.json(
          { error: 'Failed to create chat' },
          { status: 500 }
        );
      }

      await broadcastRealtimeEvent(`user:${targetId}`, 'conversation_updated', {
        conversationId: conv.id,
      });

      return NextResponse.json(
        { conversationId: conv.id, existing: false },
        { status: 201 }
      );
    }

    // Group creation: verify candidate members exist before inserting
    const candidateIds = Array.from(
      new Set(body.memberUserIds.filter((id) => id !== profile.id))
    );
    let validMemberIds: string[] = [];
    if (candidateIds.length > 0) {
      const { data: existingProfiles } = await supabase
        .from('profiles')
        .select('id')
        .in('id', candidateIds);
      validMemberIds = (existingProfiles || []).map((p) => p.id);
    }

    const { data: conv, error: convError } = await supabase
      .from('conversations')
      .insert({
        type: 'group',
        title: body.title,
        created_by: profile.id,
      })
      .select('*')
      .single();

    if (convError || !conv) {
      console.error('Group creation failed:', convError?.code);
      return NextResponse.json(
        { error: 'Failed to create group' },
        { status: 500 }
      );
    }

    const { error: memError } = await supabase
      .from('conversation_members')
      .insert([
        { conversation_id: conv.id, user_id: profile.id, role: 'admin' },
        ...validMemberIds.map((uid) => ({
          conversation_id: conv.id,
          user_id: uid,
          role: 'member' as const,
        })),
      ]);

    if (memError) {
      console.error('Group members insert failed:', memError.code);
      return NextResponse.json(
        { error: 'Failed to create group' },
        { status: 500 }
      );
    }

    for (const uid of validMemberIds) {
      await broadcastRealtimeEvent(`user:${uid}`, 'conversation_updated', {
        conversationId: conv.id,
      });
    }

    return NextResponse.json({ conversationId: conv.id }, { status: 201 });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to create conversation');
  }
}

export async function PATCH(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`conversations_patch:${profile.id}`, 40, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = patchConversationSchema.parse(rawBody);

    const supabase = getSupabaseAdmin();
    const { data: membership } = await supabase
      .from('conversation_members')
      .select('*')
      .eq('conversation_id', body.conversationId)
      .eq('user_id', profile.id)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (body.action === 'mark_read') {
      await supabase
        .from('conversation_members')
        .update({ last_read_at: new Date().toISOString() })
        .eq('id', membership.id);
      return NextResponse.json({ ok: true });
    }

    const { data: conv } = await supabase
      .from('conversations')
      .select('type')
      .eq('id', body.conversationId)
      .single();

    if (conv?.type !== 'group') {
      throw new SafeDomainError(
        'Member management is only available for group chats',
        400
      );
    }

    if (membership.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only group admins can manage members' },
        { status: 403 }
      );
    }

    let targetId = body.targetUserId;
    if (targetId) {
      const { data: exists } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', targetId)
        .maybeSingle();
      if (!exists) {
        throw new SafeDomainError('Target user not found', 404);
      }
    } else if (body.targetUsername) {
      const { data: targetProfile } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', body.targetUsername)
        .maybeSingle();
      targetId = targetProfile?.id;
    }

    if (!targetId) {
      throw new SafeDomainError('Target user not found', 404);
    }

    if (body.action === 'add_member') {
      const { error } = await supabase
        .from('conversation_members')
        .upsert(
          {
            conversation_id: body.conversationId,
            user_id: targetId,
            role: 'member',
          },
          { onConflict: 'conversation_id,user_id' }
        );
      if (error) {
        console.error('Add member failed:', error.code);
        return NextResponse.json(
          { error: 'Failed to add member' },
          { status: 500 }
        );
      }
      await broadcastRealtimeEvent(`user:${targetId}`, 'conversation_updated', {
        conversationId: body.conversationId,
      });
      return NextResponse.json({ ok: true });
    }

    if (targetId === profile.id) {
      throw new SafeDomainError('Admin cannot remove themselves here', 400);
    }
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', body.conversationId)
      .eq('user_id', targetId);
    if (error) {
      console.error('Remove member failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to remove member' },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toSafeErrorResponse(err, 'Conversation update failed');
  }
}
