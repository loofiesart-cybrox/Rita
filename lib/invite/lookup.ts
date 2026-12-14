import { getSupabaseAdmin } from '@/lib/database/supabase';
import { normalizeUsername, USERNAME_REGEX } from '@/lib/validation';

export interface PublicInviterInfo {
  username: string;
  displayName: string;
  avatarColor: string;
}

/**
 * Safely resolves only public display fields for an invite link.
 * Never exposes internal IDs, Privy IDs, or wallet addresses.
 */
export async function lookupPublicInviter(
  rawUsername: string
): Promise<PublicInviterInfo | null> {
  const clean = normalizeUsername(decodeURIComponent(rawUsername || ''));
  if (!USERNAME_REGEX.test(clean)) {
    return null;
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .select('username, display_name, avatar_color')
      .eq('username', clean)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return {
      username: data.username,
      displayName: data.display_name || `@${data.username}`,
      avatarColor: data.avatar_color || '#1F8A5B',
    };
  } catch {
    return null;
  }
}
