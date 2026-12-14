import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, MessageCircle, ShieldCheck, TrendingUp } from 'lucide-react';
import { lookupPublicInviter } from '@/lib/invite/lookup';
import { normalizeUsername } from '@/lib/validation';

// Invite pages resolve the username and public profile at request time and
// live under the global Privy provider, which reads request-bound state.
// Keep this route out of the static instant prerender path.
export const instant = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const inviter = await lookupPublicInviter(username);
  const clean = normalizeUsername(decodeURIComponent(username || '')) || 'join';

  const title = inviter
    ? `You're invited to Rita by @${inviter.username}`
    : "You're invited to join Rita";
  const description = inviter
    ? `${inviter.displayName} (@${inviter.username}) invited you to Rita — chat about tokens, explore live charts, swap on Solana, and send SOL by @username.`
    : 'Join Rita — chat about tokens, explore live charts, swap on Solana, and send SOL by @username.';

  return {
    title,
    description,
    alternates: {
      canonical: `/invite/${clean}`,
    },
    openGraph: {
      type: 'website',
      url: `/invite/${clean}`,
      siteName: 'Rita',
      title,
      description,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function InvitePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const inviter = await lookupPublicInviter(username);
  const initial = (
    inviter?.displayName?.[0] ||
    inviter?.username?.[0] ||
    'R'
  ).toUpperCase();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg-primary px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-border-hairline bg-bg-surface p-7 shadow-sm">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-base font-bold text-white">
              R
            </div>
            <span className="text-base font-semibold tracking-tight text-text-primary">
              Rita
            </span>
          </Link>
          <span className="rounded-full bg-accent-soft px-3 py-1 text-[11px] font-semibold text-accent">
            Personal Invite
          </span>
        </div>

        <div className="mt-6 flex items-center gap-3.5 rounded-2xl border border-border-hairline bg-bg-primary p-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold text-white"
            style={{ backgroundColor: inviter?.avatarColor || '#1F8A5B' }}
          >
            {initial}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-text-muted">Invited by</p>
            <p className="truncate text-sm font-semibold text-text-primary">
              {inviter ? inviter.displayName : 'A Rita member'}
            </p>
            {inviter && (
              <p className="text-xs font-medium text-accent">
                @{inviter.username}
              </p>
            )}
          </div>
        </div>

        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-text-primary">
          You&apos;re invited to Rita
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">
          {inviter
            ? `@${inviter.username} invited you to join Rita — social crypto chat on Solana.`
            : 'Join Rita — social crypto chat, live charts, and instant @username SOL transfers.'}
        </p>

        <ul className="mt-5 space-y-2.5 text-xs text-text-muted">
          <li className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 shrink-0 text-accent" />
            <span>Chat with friends and @Rita in private or group rooms</span>
          </li>
          <li className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 shrink-0 text-accent" />
            <span>Discover vetted Solana tokens, stocks &amp; live charts</span>
          </li>
          <li className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
            <span>Self-custody Solana wallet with @username SOL sends</span>
          </li>
        </ul>

        <div className="mt-6 space-y-2.5">
          <Link
            href="/login"
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <span>Accept Invite &amp; Join Rita</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[42px] w-full items-center justify-center rounded-2xl border border-border-hairline bg-bg-primary px-4 py-2.5 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
          >
            Learn more about Rita
          </Link>
        </div>
      </div>
    </main>
  );
}
