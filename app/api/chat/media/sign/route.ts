import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';

const CHAT_MEDIA_BUCKET = 'chat-media';
const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour

const CHAT_MEDIA_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

const signRequestSchema = z.object({
  paths: z
    .array(
      z
        .string()
        .trim()
        .regex(CHAT_MEDIA_PATH_REGEX, 'Invalid chat media storage path')
    )
    .min(1)
    .max(50),
});

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`chat_media_sign:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many signed URL requests. Please slow down.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const { paths } = signRequestSchema.parse(rawBody);
    const uniquePaths = Array.from(new Set(paths));

    const conversationIds = Array.from(
      new Set(uniquePaths.map((p) => p.split('/')[0]))
    );

    const supabase = getSupabaseAdmin();
    const { data: memberships, error: memError } = await supabase
      .from('conversation_members')
      .select('conversation_id')
      .eq('user_id', profile.id)
      .in('conversation_id', conversationIds);

    if (memError) {
      console.error('Media sign membership lookup failed:', memError.code);
      return NextResponse.json(
        { error: 'Failed to verify conversation access' },
        { status: 500 }
      );
    }

    const allowedConvIds = new Set(
      (memberships || []).map((m) => m.conversation_id)
    );
    for (const cid of conversationIds) {
      if (!allowedConvIds.has(cid)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { data: signedList, error: signError } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS);

    if (signError) {
      console.error('Batch signed URL generation failed:', signError.message);
      return NextResponse.json(
        { error: 'Failed to sign media URLs' },
        { status: 500 }
      );
    }

    const urls: Record<string, string> = {};
    for (const entry of signedList || []) {
      if (entry.path && entry.signedUrl) {
        urls[entry.path] = entry.signedUrl;
      }
    }

    return NextResponse.json({ urls });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to sign media URLs');
  }
}
