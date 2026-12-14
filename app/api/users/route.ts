import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import {
  getSupabaseAdmin,
  isMissingColumnError,
} from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { escapePostgrestLike, normalizeUsername } from '@/lib/validation';

const searchQuerySchema = z.object({
  q: z.string().trim().max(40).default(''),
});

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`users_search:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many user searches. Please slow down.' },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const { q } = searchQuerySchema.parse({
      q: searchParams.get('q') || '',
    });

    if (!q) {
      return NextResponse.json({ users: [] });
    }

    const safeUsernameTerm = escapePostgrestLike(normalizeUsername(q));
    const safeDisplayTerm = escapePostgrestLike(q);
    if (!safeUsernameTerm && !safeDisplayTerm) {
      return NextResponse.json({ users: [] });
    }

    const supabase = getSupabaseAdmin();
    const orFilter = `username.ilike.%${safeUsernameTerm || safeDisplayTerm}%,display_name.ilike.%${
      safeDisplayTerm || safeUsernameTerm
    }%`;

    let { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_color, avatar_url, biography')
      .neq('id', profile.id)
      .or(orFilter)
      .limit(20);

    if (isMissingColumnError(error, 'avatar_url')) {
      const fallback = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_color, biography')
        .neq('id', profile.id)
        .or(orFilter)
        .limit(20);
      data = (fallback.data || []).map((u) => ({ ...u, avatar_url: null }));
      error = fallback.error;
    }

    if (error) {
      console.error('User search failed:', error.code);
      return NextResponse.json({ error: 'User search failed' }, { status: 500 });
    }

    return NextResponse.json({ users: data || [] });
  } catch (err) {
    return toSafeErrorResponse(err, 'User search failed');
  }
}
