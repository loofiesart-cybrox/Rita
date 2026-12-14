import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requirePrivyAuth,
  SafeDomainError,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import {
  getSupabaseAdmin,
  isMissingColumnError,
} from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import {
  normalizeUsername,
  pickAvatarColor,
  USERNAME_REGEX,
} from '@/lib/validation';
import { fetchPrivySolanaEmbeddedWallet } from '@/services/privy/server';

const PROFILE_SAFE_SELECT =
  'id, username, display_name, avatar_color, avatar_url, biography, created_at';
const PROFILE_CORE_SELECT =
  'id, username, display_name, avatar_color, biography, created_at';
const WALLET_SAFE_SELECT =
  'id, user_id, public_address, network, created_at';

function summarizeDbError(error: {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}) {
  return {
    code: error.code || null,
    message: error.message || null,
    details: error.details || null,
    hint: error.hint || null,
  };
}

function dbFailureResponse(
  publicError: string,
  error: {
    code?: string | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
  } | null | undefined,
  status = 500
) {
  const summary = error ? summarizeDbError(error) : null;
  const devReason =
    summary?.message || summary?.details || summary?.code || 'Database error';
  return NextResponse.json(
    {
      error: publicError,
      ...(process.env.NODE_ENV !== 'production' ? { reason: devReason } : {}),
    },
    { status }
  );
}

const onboardingPostSchema = z.object({
  username: z
    .string()
    .trim()
    .transform(normalizeUsername)
    .refine(
      (v) => USERNAME_REGEX.test(v),
      'Username must be 3–20 lowercase letters, numbers, or underscores'
    ),
  displayName: z.string().trim().max(40).optional(),
  biography: z.string().trim().max(160).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

const profilePatchSchema = z
  .object({
    displayName: z.string().trim().min(1).max(40).optional(),
    biography: z.string().trim().max(160).optional(),
    avatarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.displayName !== undefined ||
      d.biography !== undefined ||
      d.avatarColor !== undefined,
    'Provide at least one profile field to update'
  );

export async function GET(req: Request) {
  try {
    const { privyUserId } = await requirePrivyAuth(req);
    const rate = checkRateLimit(`auth_sync_get:${privyUserId}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many session sync requests. Please try again shortly.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();

    let { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select(PROFILE_SAFE_SELECT)
      .eq('privy_user_id', privyUserId)
      .maybeSingle();

    if (isMissingColumnError(profileError, 'avatar_url')) {
      const fallback = await supabase
        .from('profiles')
        .select(PROFILE_CORE_SELECT)
        .eq('privy_user_id', privyUserId)
        .maybeSingle();
      profile = fallback.data
        ? { ...fallback.data, avatar_url: null }
        : null;
      profileError = fallback.error;
    }

    if (profileError) {
      console.error('Supabase profile sync error:', summarizeDbError(profileError));
      return dbFailureResponse('Failed to load profile', profileError, 500);
    }

    if (!profile) {
      return NextResponse.json({
        exists: false,
        onboarded: false,
        profile: null,
        wallet: null,
      });
    }

    const { data: initialWallet, error: walletError } = await supabase
      .from('wallets')
      .select(WALLET_SAFE_SELECT)
      .eq('user_id', profile.id)
      .maybeSingle();

    if (walletError) {
      console.error('Supabase wallet sync error:', summarizeDbError(walletError));
      return dbFailureResponse('Failed to load wallet', walletError, 500);
    }

    let wallet = initialWallet;

    // Sync wallet strictly from verified Privy server API if missing locally
    if (!wallet) {
      const privyWallet = await fetchPrivySolanaEmbeddedWallet(privyUserId).catch(
        () => null
      );
      if (privyWallet) {
        const { data: inserted } = await supabase
          .from('wallets')
          .upsert(
            {
              user_id: profile.id,
              provider: 'privy',
              provider_wallet_id: privyWallet.walletId,
              public_address: privyWallet.address,
              network: 'solana-mainnet',
            },
            { onConflict: 'user_id' }
          )
          .select(WALLET_SAFE_SELECT)
          .single();
        wallet = inserted;
      }
    }

    return NextResponse.json({
      exists: true,
      onboarded: true,
      profile,
      wallet: wallet || null,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to sync session');
  }
}

export async function POST(req: Request) {
  try {
    const { privyUserId } = await requirePrivyAuth(req);
    const rate = checkRateLimit(`auth_sync_post:${privyUserId}`, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many onboarding attempts. Please wait a moment.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = onboardingPostSchema.parse(rawBody);
    const username = body.username;
    const displayName = body.displayName || username;
    const biography = body.biography || '';
    const avatarColor = body.avatarColor || pickAvatarColor(username);

    const supabase = getSupabaseAdmin();

    // Check if user already has a profile
    let { data: existingSelf, error: existingErr } = await supabase
      .from('profiles')
      .select(PROFILE_SAFE_SELECT)
      .eq('privy_user_id', privyUserId)
      .maybeSingle();

    if (isMissingColumnError(existingErr, 'avatar_url')) {
      const fallback = await supabase
        .from('profiles')
        .select(PROFILE_CORE_SELECT)
        .eq('privy_user_id', privyUserId)
        .maybeSingle();
      existingSelf = fallback.data
        ? { ...fallback.data, avatar_url: null }
        : null;
      existingErr = fallback.error;
    }

    if (existingSelf) {
      if (existingSelf.username !== username) {
        return NextResponse.json(
          { error: 'Username is permanent and cannot be changed once claimed' },
          { status: 409 }
        );
      }
      const { data: existingWallet } = await supabase
        .from('wallets')
        .select(WALLET_SAFE_SELECT)
        .eq('user_id', existingSelf.id)
        .maybeSingle();
      return NextResponse.json({
        onboarded: true,
        profile: existingSelf,
        wallet: existingWallet || null,
      });
    }

    // Ensure username is unclaimed
    const { data: conflict } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (conflict) {
      throw new SafeDomainError(`@${username} is already taken`, 409);
    }

    // Derive embedded Solana wallet strictly from verified Privy user account
    const privyWallet = await fetchPrivySolanaEmbeddedWallet(privyUserId).catch(
      () => null
    );
    if (!privyWallet?.address) {
      throw new SafeDomainError(
        'Embedded Solana wallet is still provisioning. Please retry in a moment.',
        409
      );
    }

    const insertPayload = {
      privy_user_id: privyUserId,
      username,
      display_name: displayName || username,
      avatar_color: avatarColor,
      biography,
    };

    let { data: profile, error: insertError } = await supabase
      .from('profiles')
      .insert(insertPayload)
      .select(PROFILE_SAFE_SELECT)
      .single();

    if (isMissingColumnError(insertError, 'avatar_url')) {
      const fallback = await supabase
        .from('profiles')
        .insert(insertPayload)
        .select(PROFILE_CORE_SELECT)
        .single();
      profile = fallback.data
        ? { ...fallback.data, avatar_url: null }
        : null;
      insertError = fallback.error;
    }

    if (insertError || !profile) {
      console.error(
        'Profile insert failed:',
        insertError ? summarizeDbError(insertError) : 'Missing profile row'
      );
      return dbFailureResponse('Failed to create profile', insertError, 500);
    }

    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .insert({
        user_id: profile.id,
        provider: 'privy',
        provider_wallet_id: privyWallet.walletId || null,
        public_address: privyWallet.address,
        network: 'solana-mainnet',
      })
      .select(WALLET_SAFE_SELECT)
      .single();

    if (walletError) {
      console.error('Wallet insert failed:', summarizeDbError(walletError));
      await supabase.from('profiles').delete().eq('id', profile.id);
      return dbFailureResponse('Failed to link embedded wallet', walletError, 500);
    }

    return NextResponse.json({
      onboarded: true,
      profile,
      wallet,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Onboarding failed');
  }
}

export async function PATCH(req: Request) {
  try {
    const { privyUserId } = await requirePrivyAuth(req);
    const rate = checkRateLimit(`auth_sync_patch:${privyUserId}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many profile updates. Please wait a moment.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    if (
      rawBody &&
      typeof rawBody === 'object' &&
      'username' in rawBody &&
      (rawBody as Record<string, unknown>).username !== undefined
    ) {
      return NextResponse.json(
        { error: 'Username is permanent and cannot be changed once claimed' },
        { status: 403 }
      );
    }
    const body = profilePatchSchema.parse(rawBody);

    const updates: Record<string, string> = {};
    if (body.displayName !== undefined) {
      updates.display_name = body.displayName;
    }
    if (body.biography !== undefined) {
      updates.biography = body.biography;
    }
    if (body.avatarColor !== undefined) {
      updates.avatar_color = body.avatarColor;
    }

    const supabase = getSupabaseAdmin();
    let { data: profile, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('privy_user_id', privyUserId)
      .select(PROFILE_SAFE_SELECT)
      .single();

    if (isMissingColumnError(error, 'avatar_url')) {
      const fallback = await supabase
        .from('profiles')
        .update(updates)
        .eq('privy_user_id', privyUserId)
        .select(PROFILE_CORE_SELECT)
        .single();
      profile = fallback.data
        ? { ...fallback.data, avatar_url: null }
        : null;
      error = fallback.error;
    }

    if (error) {
      console.error('Profile patch failed:', summarizeDbError(error));
      return dbFailureResponse('Profile update failed', error, 400);
    }

    return NextResponse.json({ profile });
  } catch (err) {
    return toSafeErrorResponse(err, 'Profile update failed');
  }
}
