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
import { usernameSchema, uuidSchema } from '@/lib/validation';

const friendActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('request').default('request'),
      targetUserId: uuidSchema.optional(),
      targetUsername: usernameSchema.optional(),
    })
    .refine(
      (d) => Boolean(d.targetUserId || d.targetUsername),
      'Specify targetUserId or targetUsername'
    ),
  z.object({
    action: z.literal('accept'),
    friendshipId: uuidSchema,
  }),
  z.object({
    action: z.literal('decline'),
    friendshipId: uuidSchema,
  }),
  z.object({
    action: z.literal('remove'),
    friendshipId: uuidSchema,
  }),
]);

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`friends_get:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();
    let { data, error } = await supabase
      .from('friendships')
      .select(
        `
        id, requester_id, recipient_id, status, created_at,
        requester:profiles!friendships_requester_id_fkey(id, username, display_name, avatar_color, avatar_url, biography),
        recipient:profiles!friendships_recipient_id_fkey(id, username, display_name, avatar_color, avatar_url, biography)
      `
      )
      .or(`requester_id.eq.${profile.id},recipient_id.eq.${profile.id}`)
      .order('created_at', { ascending: false });

    if (isMissingColumnError(error, 'avatar_url')) {
      const fallback = await supabase
        .from('friendships')
        .select(
          `
          id, requester_id, recipient_id, status, created_at,
          requester:profiles!friendships_requester_id_fkey(id, username, display_name, avatar_color, biography),
          recipient:profiles!friendships_recipient_id_fkey(id, username, display_name, avatar_color, biography)
        `
        )
        .or(`requester_id.eq.${profile.id},recipient_id.eq.${profile.id}`)
        .order('created_at', { ascending: false });
      data = (fallback.data || []).map((row) => ({
        ...row,
        requester: row.requester,
        recipient: row.recipient,
      })) as typeof data;
      error = fallback.error;
    }

    if (error) {
      console.error('Friends fetch failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to load friends' },
        { status: 500 }
      );
    }

    return NextResponse.json({ friendships: data || [] });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load friends');
  }
}

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`friends_post:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many friend requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    const rawBody = (await req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const normalizedInput = {
      ...rawBody,
      action: rawBody.action || 'request',
    };
    const body = friendActionSchema.parse(normalizedInput);

    const supabase = getSupabaseAdmin();

    if (body.action === 'request') {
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
        throw new SafeDomainError('Cannot send a friend request to yourself', 400);
      }

      // Check existing relationship in either direction
      const { data: existing } = await supabase
        .from('friendships')
        .select('*')
        .or(
          `and(requester_id.eq.${profile.id},recipient_id.eq.${targetId}),and(requester_id.eq.${targetId},recipient_id.eq.${profile.id})`
        )
        .maybeSingle();

      if (existing) {
        if (existing.status === 'accepted') {
          throw new SafeDomainError('Already friends', 409);
        }
        if (existing.status === 'pending') {
          throw new SafeDomainError('Friend request already pending', 409);
        }
        const { data: reopened, error } = await supabase
          .from('friendships')
          .update({
            requester_id: profile.id,
            recipient_id: targetId,
            status: 'pending',
          })
          .eq('id', existing.id)
          .select('*')
          .single();

        if (error) {
          console.error('Friend reopen failed:', error.code);
          return NextResponse.json(
            { error: 'Friend action failed' },
            { status: 500 }
          );
        }
        return NextResponse.json({ friendship: reopened });
      }

      const { data: created, error } = await supabase
        .from('friendships')
        .insert({
          requester_id: profile.id,
          recipient_id: targetId,
          status: 'pending',
        })
        .select('*')
        .single();

      if (error) {
        console.error('Friend insert failed:', error.code);
        return NextResponse.json(
          { error: 'Friend action failed' },
          { status: 500 }
        );
      }
      return NextResponse.json({ friendship: created }, { status: 201 });
    }

    const { data: friendship } = await supabase
      .from('friendships')
      .select('*')
      .eq('id', body.friendshipId)
      .maybeSingle();

    if (!friendship) {
      throw new SafeDomainError('Friendship not found', 404);
    }

    const isParticipant =
      friendship.requester_id === profile.id ||
      friendship.recipient_id === profile.id;
    if (!isParticipant) {
      throw new SafeDomainError('Forbidden', 403);
    }

    if (body.action === 'accept' || body.action === 'decline') {
      if (friendship.recipient_id !== profile.id) {
        throw new SafeDomainError(
          'Only the recipient can accept or decline',
          403
        );
      }
      const nextStatus = body.action === 'accept' ? 'accepted' : 'declined';
      const { data: updated, error } = await supabase
        .from('friendships')
        .update({ status: nextStatus })
        .eq('id', friendship.id)
        .select('*')
        .single();

      if (error) {
        console.error('Friend update failed:', error.code);
        return NextResponse.json(
          { error: 'Friend action failed' },
          { status: 500 }
        );
      }
      return NextResponse.json({ friendship: updated });
    }

    const { error } = await supabase
      .from('friendships')
      .delete()
      .eq('id', friendship.id);

    if (error) {
      console.error('Friend delete failed:', error.code);
      return NextResponse.json(
        { error: 'Friend action failed' },
        { status: 500 }
      );
    }
    return NextResponse.json({ removed: true });
  } catch (err) {
    return toSafeErrorResponse(err, 'Friend action failed');
  }
}
