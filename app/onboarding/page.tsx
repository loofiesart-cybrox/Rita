'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Wallet } from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { shortenAddress } from '@/lib/format';
import { AVATAR_COLORS, isValidUsername, normalizeUsername } from '@/lib/validation';
import { AvatarUploader } from '@/components/profile/AvatarUploader';
import { useToast } from '@/components/shared/ToastProvider';
import { AmbientTokenField } from '@/components/ui/AmbientTokenField';

export default function OnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();
  const {
    ready,
    authenticated,
    loadingProfile,
    onboarded,
    needsOnboarding,
    syncError,
    embeddedWalletAddress,
    getAccessToken,
    refreshSession,
    logout,
  } = useRitaSession();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [biography, setBiography] = useState('');
  const [avatarColor, setAvatarColor] = useState<string>(AVATAR_COLORS[0]);
  const [pendingAvatar, setPendingAvatar] = useState<{
    blob: Blob;
    fileName: string;
    previewUrl: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pendingAvatar?.previewUrl) {
        URL.revokeObjectURL(pendingAvatar.previewUrl);
      }
    };
  }, [pendingAvatar]);

  useEffect(() => {
    if (!ready || loadingProfile) return;
    if (!authenticated) {
      router.replace('/login');
    } else if (onboarded) {
      router.replace('/chats');
    }
  }, [ready, loadingProfile, authenticated, onboarded, router]);

  // Never flash the "Claim your @username" screen while session state resolves or if already onboarded
  if (!ready || loadingProfile || !authenticated || onboarded) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg-primary px-5 py-10">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-border-hairline bg-bg-surface p-7 shadow-xs">
          <div className="h-7 w-48 animate-pulse rounded-xl bg-bg-muted" />
          <div className="h-4 w-64 animate-pulse rounded-lg bg-bg-muted" />
          <div className="h-12 animate-pulse rounded-2xl bg-bg-muted" />
          <div className="h-12 animate-pulse rounded-2xl bg-bg-muted" />
        </div>
      </div>
    );
  }

  // Never fall back to onboarding if /api/auth/sync failed with 401/500/network error
  if (syncError || !needsOnboarding) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg-primary px-5 py-10">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-border-hairline bg-bg-surface p-7 shadow-xs">
          <h1 className="text-xl font-semibold text-text-primary">
            Unable to verify session
          </h1>
          <p className="rounded-2xl bg-danger-soft px-4 py-3 text-xs text-danger">
            {syncError || 'Could not confirm your profile status. Please retry.'}
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="min-h-[44px] flex-1 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => logout().then(() => router.replace('/login'))}
              className="min-h-[44px] flex-1 rounded-xl border border-border-hairline bg-bg-primary px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-muted"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const normalized = normalizeUsername(username);
  const validUsername = isValidUsername(normalized);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validUsername) {
      setError('Username must be 3–20 lowercase letters, numbers, or underscores.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/auth/sync', getAccessToken, {
        method: 'POST',
        body: JSON.stringify({
          username: normalized,
          displayName: displayName.trim() || normalized,
          biography: biography.trim(),
          avatarColor,
        }),
      });

      if (pendingAvatar) {
        try {
          const formData = new FormData();
          formData.append('file', pendingAvatar.blob, pendingAvatar.fileName);
          await apiFetch('/api/profile/avatar', getAccessToken, {
            method: 'POST',
            body: formData,
          });
        } catch {
          toast({
            variant: 'info',
            title: 'Account created — you can re-upload your photo in Profile',
          });
        }
      }

      await refreshSession();
      toast({
        variant: 'success',
        title: `Welcome to Rita, @${normalized}`,
      });
      router.replace('/chats');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-x-clip bg-bg-primary px-5 py-10">
      <AmbientTokenField variant="auth" />
      <div className="relative z-10 w-full max-w-md rounded-3xl border border-border-hairline bg-bg-surface p-7 shadow-xs">
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold text-text-primary">
              Claim your @username
            </h1>
            <p className="mt-1 text-xs text-text-muted">
              Friends can message you and send Solana tokens directly to this handle.
            </p>
          </div>
          <AvatarUploader
            name={displayName || normalized || 'R'}
            avatarUrl={pendingAvatar?.previewUrl || null}
            color={avatarColor}
            size="lg"
            busy={submitting}
            onSelectBlob={(blob, fileName) => {
              const previewUrl = URL.createObjectURL(blob);
              setPendingAvatar({ blob, fileName, previewUrl });
            }}
            onRemove={() => setPendingAvatar(null)}
            onError={(msg) => setError(msg)}
          />
        </div>

        <div className="mt-5 flex items-center justify-between rounded-2xl border border-border-hairline bg-bg-primary px-3.5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-2 text-text-muted">
            <Wallet className="h-4 w-4 text-accent" />
            Embedded Solana Wallet
          </span>
          <span className="font-mono font-medium text-text-primary">
            {embeddedWalletAddress
              ? shortenAddress(embeddedWalletAddress, 6)
              : 'Provisioning…'}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-text-primary">
              Username
            </label>
            <div className="mt-1.5 flex items-center rounded-xl border border-border-hairline bg-bg-primary px-3 focus-within:border-accent">
              <span className="text-sm text-text-muted">@</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="alex_sol"
                className="min-h-[44px] w-full bg-transparent py-2.5 pl-1 text-base text-text-primary outline-none md:text-sm"
                required
              />
            </div>
            <p className="mt-1 text-[11px] text-text-muted">
              3–20 characters: lowercase letters, numbers, underscores.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-text-primary">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Alex"
              maxLength={40}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2.5 text-base text-text-primary outline-none focus:border-accent md:text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-primary">
              Short Bio <span className="text-text-muted">(optional)</span>
            </label>
            <input
              type="text"
              value={biography}
              onChange={(e) => setBiography(e.target.value)}
              placeholder="Exploring Solana tokens with friends"
              maxLength={160}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2.5 text-base text-text-primary outline-none focus:border-accent md:text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-primary">
              Avatar Color
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAvatarColor(c)}
                  className={`h-7 w-7 rounded-full transition-transform ${
                    avatarColor === c
                      ? 'scale-110 ring-2 ring-text-primary ring-offset-2 ring-offset-bg-surface'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Select color ${c}`}
                />
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !validUsername || !embeddedWalletAddress}
            className="min-h-[44px] w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {submitting ? 'Creating account…' : 'Complete Setup'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => logout().then(() => router.replace('/login'))}
          className="mt-4 min-h-[44px] w-full text-center text-xs text-text-muted hover:text-text-primary"
        >
          Sign out and switch account
        </button>
      </div>
    </div>
  );
}
