'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, BarChart2, MessageCircle, ShieldCheck } from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { RitaLogoMark } from '@/components/landing/LandingArtwork';
import { AmbientTokenField } from '@/components/ui/AmbientTokenField';

export default function LoginPage() {
  const router = useRouter();
  const {
    privyConfigured,
    ready,
    authenticated,
    loadingProfile,
    onboarded,
    needsOnboarding,
    syncError,
    login,
    logout,
    refreshSession,
  } = useRitaSession();

  const autoLoginAttemptedRef = useRef(false);
  const [showManualTrigger, setShowManualTrigger] = useState(false);

  // Immediately redirect authenticated users to chats or onboarding
  useEffect(() => {
    if (!privyConfigured || !ready || loadingProfile || !authenticated) return;
    if (onboarded) {
      router.replace('/chats');
    } else if (needsOnboarding && !syncError) {
      router.replace('/onboarding');
    }
  }, [
    privyConfigured,
    ready,
    loadingProfile,
    authenticated,
    onboarded,
    needsOnboarding,
    syncError,
    router,
  ]);

  // Auto-invoke Privy's login() once on mount for unauthenticated visitors
  useEffect(() => {
    if (!privyConfigured || !ready) return;

    if (authenticated) {
      autoLoginAttemptedRef.current = false;
      return;
    }

    if (!autoLoginAttemptedRef.current) {
      autoLoginAttemptedRef.current = true;
      login();
    }

    const timer = window.setTimeout(() => {
      setShowManualTrigger(true);
    }, 800);

    return () => window.clearTimeout(timer);
  }, [privyConfigured, ready, authenticated, login]);

  return (
    <div className="relative flex min-h-[100dvh] flex-col justify-between overflow-x-clip bg-bg-primary px-5 py-8 text-text-primary">
      <AmbientTokenField variant="auth" />

      <div className="relative z-10 mx-auto flex w-full max-w-md items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <RitaLogoMark className="h-9 w-9 shadow-xs" />
          <span className="text-lg font-bold tracking-tight text-text-primary">
            Rita
          </span>
        </Link>
        <span className="rounded-full border border-border-hairline bg-bg-surface px-2.5 py-1 text-[11px] font-medium text-text-muted">
          Solana Mainnet
        </span>
      </div>

      <main className="relative z-10 mx-auto my-10 w-full max-w-md rounded-3xl border border-border-hairline bg-bg-surface p-7 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.22)]">
        <h1 className="text-2xl font-bold tracking-tight text-text-primary">
          Connect with friends on Rita
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-text-muted">
          Message friends, check live CoinGecko market data, ask{' '}
          <span className="font-semibold text-accent">@Rita</span>, buy via
          Jupiter, and send to @usernames inside chat.
        </p>

        <div className="mt-6 space-y-3">
          <div className="flex items-start gap-3 rounded-2xl bg-bg-primary p-3">
            <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="text-xs font-semibold text-text-primary">
                Conversation-first crypto
              </p>
              <p className="text-xs text-text-muted">
                Tap $TICKER mentions or ask @Rita right inside private and group
                chats.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl bg-bg-primary p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="text-xs font-semibold text-text-primary">
                Self-custody embedded Solana wallet
              </p>
              <p className="text-xs text-text-muted">
                Provisioned automatically by Privy—exportable anytime, with no
                browser extensions required.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl bg-bg-primary p-3">
            <BarChart2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <p className="text-xs font-semibold text-text-primary">
                You sign every action
              </p>
              <p className="text-xs text-text-muted">
                @Rita prepares exact quotes and previews; nothing executes
                without your confirmation.
              </p>
            </div>
          </div>
        </div>

        {!privyConfigured ? (
          <div className="mt-6 rounded-2xl border border-border-hairline bg-bg-muted p-4 text-xs text-text-muted">
            Configure <code className="font-mono">NEXT_PUBLIC_PRIVY_APP_ID</code>{' '}
            in <code className="font-mono">.env.local</code> to enable Privy
            sign-in.
          </div>
        ) : authenticated && syncError ? (
          <div className="mt-6 space-y-3 rounded-2xl border border-danger/30 bg-danger-soft p-4">
            <p className="text-xs font-medium text-danger">{syncError}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void refreshSession()}
                className="min-h-[44px] flex-1 cursor-pointer rounded-xl bg-cta-bg px-4 py-2 text-xs font-semibold text-cta-fg hover:bg-cta-hover"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="min-h-[44px] flex-1 cursor-pointer rounded-xl border border-border-hairline bg-bg-surface px-4 py-2 text-xs font-semibold text-text-primary hover:bg-bg-muted"
              >
                Sign out
              </button>
            </div>
          </div>
        ) : authenticated ? (
          <div className="mt-6 flex min-h-[44px] items-center justify-center gap-2.5 rounded-2xl border border-border-hairline bg-bg-primary px-4 py-3 text-xs font-medium text-text-muted">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            <span>
              {loadingProfile
                ? 'Syncing your Rita account…'
                : 'Taking you to Rita…'}
            </span>
          </div>
        ) : !ready || !showManualTrigger ? (
          <div className="mt-6 flex min-h-[44px] items-center justify-center gap-2.5 rounded-2xl border border-border-hairline bg-bg-primary px-4 py-3 text-xs font-medium text-text-muted">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-primary border-t-transparent" />
            <span>Opening sign-in…</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={login}
            className="mt-6 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-cta-bg px-5 py-3 text-sm font-semibold text-cta-fg transition-colors duration-150 hover:bg-cta-hover"
          >
            <span>Open sign-in</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-md text-center text-xs text-text-muted">
        Market data by CoinGecko · Embedded wallets by Privy
      </footer>
    </div>
  );
}
