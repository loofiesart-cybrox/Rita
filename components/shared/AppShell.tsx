'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Compass,
  MessageCircle,
  Moon,
  Sun,
  User,
  Wallet,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { useTheme } from '@/components/shared/ThemeProvider';
import { UserAvatar } from '@/components/shared/UserAvatar';

interface AppShellProps {
  children: React.ReactNode;
  unreadCount?: number;
}

const NAV_ITEMS = [
  { href: '/chats', label: 'Chats', icon: MessageCircle },
  { href: '/discover', label: 'Discover', icon: Compass },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  { href: '/profile', label: 'Profile', icon: User },
] as const;

export function AppShell({ children, unreadCount = 0 }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const {
    privyConfigured,
    ready,
    authenticated,
    loadingProfile,
    onboarded,
    needsOnboarding,
    syncError,
    profile,
    refreshSession,
    logout,
  } = useRitaSession();

  useEffect(() => {
    if (!privyConfigured) return;
    if (!ready || loadingProfile) return;
    if (!authenticated) {
      router.replace('/login');
      return;
    }
    if (needsOnboarding && !syncError) {
      router.replace('/onboarding');
    }
  }, [
    privyConfigured,
    ready,
    authenticated,
    loadingProfile,
    needsOnboarding,
    syncError,
    router,
  ]);

  if (!privyConfigured) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg-primary p-6">
        <div className="max-w-md rounded-2xl border border-border-hairline bg-bg-surface p-6 text-center">
          <h1 className="text-lg font-semibold text-text-primary">
            Rita Setup Required
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            Add your Privy, Supabase, CoinGecko, Solana RPC, and Groq/Gemini keys to{' '}
            <code className="rounded bg-bg-muted px-1.5 py-0.5 font-mono text-xs">
              .env.local
            </code>{' '}
            to launch live authentication and wallets.
          </p>
        </div>
      </div>
    );
  }

  if (authenticated && !loadingProfile && syncError && !onboarded) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg-primary p-6">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-border-hairline bg-bg-surface p-6 text-center">
          <h1 className="text-lg font-semibold text-text-primary">
            Unable to verify session
          </h1>
          <p className="rounded-2xl bg-danger-soft px-4 py-3 text-xs text-danger">
            {syncError}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="min-h-[44px] flex-1 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => logout().then(() => router.replace('/login'))}
              className="min-h-[44px] flex-1 rounded-xl border border-border-hairline bg-bg-primary px-4 py-2 text-xs font-semibold text-text-primary hover:bg-bg-muted"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!ready || loadingProfile || !authenticated || !onboarded) {
    return (
      <div className="flex h-[100dvh] w-full overflow-hidden bg-bg-primary">
        <div className="hidden w-60 shrink-0 border-r border-border-hairline bg-bg-surface p-4 md:block">
          <div className="h-8 w-24 animate-pulse rounded-xl bg-bg-muted" />
          <div className="mt-6 space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-xl bg-bg-muted" />
            ))}
          </div>
        </div>
        <div className="flex-1 space-y-4 p-6">
          <div className="h-10 w-48 animate-pulse rounded-xl bg-bg-muted" />
          <div className="h-32 animate-pulse rounded-2xl bg-bg-surface" />
          <div className="h-48 animate-pulse rounded-2xl bg-bg-surface" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full overflow-x-hidden overflow-y-hidden bg-bg-primary text-text-primary">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-border-hairline bg-bg-surface px-3 py-4 md:flex">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2.5">
            <Link href="/chats" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-sm font-bold text-white">
                R
              </div>
              <span className="text-base font-semibold tracking-tight text-text-primary">
                Rita
              </span>
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
              aria-label="Toggle theme"
              title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Ash Dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex min-h-[44px] items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-accent-soft text-accent'
                      : 'text-text-muted hover:bg-bg-muted hover:text-text-primary'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </span>
                  {href === '/chats' && unreadCount > 0 && (
                    <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {profile && (
          <Link
            href="/profile"
            className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-border-hairline bg-bg-primary p-2.5 transition-colors hover:bg-bg-muted"
          >
            <UserAvatar
              name={profile.display_name || profile.username}
              avatarUrl={profile.avatar_url}
              color={profile.avatar_color}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-text-primary">
                {profile.display_name || profile.username}
              </div>
              <div className="truncate text-[11px] text-text-muted">
                @{profile.username}
              </div>
            </div>
          </Link>
        )}
      </aside>

      {/* Main Content Area */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex min-h-[calc(4rem+env(safe-area-inset-bottom))] items-center justify-around border-t border-border-hairline bg-bg-surface px-2 pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`relative flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition-colors ${
                active ? 'text-accent' : 'text-text-muted'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {href === '/chats' && unreadCount > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </div>
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
