'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { useExportWallet } from '@privy-io/react-auth/solana';
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  KeyRound,
  LogOut,
  MessageCircle,
  Moon,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { shortenAddress } from '@/lib/format';
import { AVATAR_COLORS } from '@/lib/validation';
import { AppShell } from '@/components/shared/AppShell';
import { CopyButton } from '@/components/shared/CopyButton';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { AvatarUploader } from '@/components/profile/AvatarUploader';
import { useTheme } from '@/components/shared/ThemeProvider';
import { useToast } from '@/components/shared/ToastProvider';
import { PrivateDepositSheet } from '@/components/wallet/PrivateDepositSheet';
import type { FriendshipRecord, PublicProfile } from '@/types';

export default function ProfilePage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const {
    profile,
    wallet,
    onboarded,
    getAccessToken,
    refreshSession,
    updateProfileLocal,
    logout,
  } = useRitaSession();
  const [avatarBusy, setAvatarBusy] = useState(false);
  const { user, ready, authenticated } = usePrivy();
  const { exportWallet } = useExportWallet();
  const [exporting, setExporting] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);

  const solanaWallet = user?.linkedAccounts?.find(
    (account) =>
      account.type === 'wallet' &&
      'walletClientType' in account &&
      account.walletClientType === 'privy' &&
      'chainType' in account &&
      account.chainType === 'solana' &&
      'address' in account &&
      typeof account.address === 'string'
  );
  const solanaWalletAddress =
    solanaWallet && 'address' in solanaWallet
      ? String(solanaWallet.address)
      : null;

  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null);
  const [biographyDraft, setBiographyDraft] = useState<string | null>(null);
  const [avatarColorDraft, setAvatarColorDraft] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [friendships, setFriendships] = useState<FriendshipRecord[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<PublicProfile[]>([]);

  const displayName = displayNameDraft ?? profile?.display_name ?? '';
  const biography = biographyDraft ?? profile?.biography ?? '';
  const avatarColor = avatarColorDraft ?? profile?.avatar_color ?? '#1F8A5B';

  const loadFriends = useCallback(async () => {
    if (!onboarded) return;
    try {
      const res = await apiFetch<{ friendships: FriendshipRecord[] }>(
        '/api/friends',
        getAccessToken
      );
      setFriendships(res.friendships);
    } catch {
      // Ignore
    }
  }, [onboarded, getAccessToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadFriends();
    });
    return () => {
      active = false;
    };
  }, [loadFriends]);

  useEffect(() => {
    if (!userQuery.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ users: PublicProfile[] }>(
        `/api/users?q=${encodeURIComponent(userQuery.trim())}`,
        getAccessToken
      )
        .then((res) => setUserResults(res.users))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [userQuery, getAccessToken]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch('/api/auth/sync', getAccessToken, {
        method: 'PATCH',
        body: JSON.stringify({ displayName, biography, avatarColor }),
      });
      await refreshSession();
      toast({ variant: 'success', title: 'Profile updated' });
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Update failed',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleInviteFriends = async () => {
    if (!profile?.username || typeof window === 'undefined') return;
    const inviteUrl = `${window.location.origin}/invite/${profile.username}`;
    const shareTitle = "You're invited to Rita";
    const shareText = `You're invited to join me on Rita — add me as @${profile.username}!`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast({
        variant: 'success',
        title: 'Invite link copied',
        description: 'Share it on WhatsApp or social media for a dedicated invite card.',
      });
    } catch {
      toast({
        variant: 'error',
        title: 'Could not copy invite link',
      });
    }
  };

  const handleFriendAction = async (
    action: 'request' | 'accept' | 'decline' | 'remove',
    payload: { targetUserId?: string; friendshipId?: string }
  ) => {
    try {
      await apiFetch('/api/friends', getAccessToken, {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      });
      await loadFriends();
      toast({
        variant: 'success',
        title:
          action === 'request'
            ? 'Friend request sent'
            : action === 'accept'
            ? 'Friend request accepted'
            : action === 'decline'
            ? 'Friend request declined'
            : 'Contact removed',
      });
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Action failed',
      });
    }
  };

  const startDirectChat = async (targetUserId: string) => {
    try {
      const res = await apiFetch<{ conversationId: string }>(
        '/api/conversations',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({ type: 'private', targetUserId }),
        }
      );
      router.push(`/chats?c=${encodeURIComponent(res.conversationId)}`);
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to open chat',
      });
    }
  };

  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.recipient_id === profile?.id
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requester_id === profile?.id
  );
  const acceptedFriends = friendships.filter((f) => f.status === 'accepted');

  const handleAvatarUpload = async (blob: Blob, fileName: string) => {
    setAvatarBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', blob, fileName);
      const res = await apiFetch<{ avatar_url: string }>(
        '/api/profile/avatar',
        getAccessToken,
        {
          method: 'POST',
          body: formData,
        }
      );
      updateProfileLocal({ avatar_url: res.avatar_url });
      await refreshSession();
      toast({ variant: 'success', title: 'Profile photo updated' });
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Photo upload failed',
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    try {
      await apiFetch<{ avatar_url: null }>(
        '/api/profile/avatar',
        getAccessToken,
        { method: 'DELETE' }
      );
      updateProfileLocal({ avatar_url: null });
      await refreshSession();
      toast({ variant: 'success', title: 'Profile photo removed' });
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Unable to remove photo',
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 md:px-8">
        <div className="mx-auto max-w-3xl min-w-0 space-y-6">
          {/* Profile Card */}
          <section className="rounded-3xl border border-border-hairline bg-bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <AvatarUploader
                  name={displayName || profile?.username || 'R'}
                  avatarUrl={profile?.avatar_url}
                  color={avatarColor}
                  size="lg"
                  busy={avatarBusy}
                  onSelectBlob={handleAvatarUpload}
                  onRemove={handleAvatarRemove}
                  onError={(message) =>
                    toast({ variant: 'error', title: message })
                  }
                />
                <div>
                  <h1 className="text-lg font-semibold text-text-primary">
                    {profile?.display_name || profile?.username}
                  </h1>
                  <p className="text-xs font-medium text-accent">
                    @{profile?.username}
                    <span className="ml-1.5 text-[10px] font-normal text-text-muted">
                      · Permanent
                    </span>
                  </p>
                  {(wallet?.public_address || solanaWalletAddress) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-text-muted">
                        {shortenAddress(
                          (wallet?.public_address || solanaWalletAddress)!,
                          6
                        )}
                      </span>
                      <CopyButton
                        value={(wallet?.public_address || solanaWalletAddress)!}
                      />
                      <button
                        type="button"
                        onClick={() => setDepositOpen(true)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
                      >
                        <ArrowDownToLine className="h-3 w-3" />
                        <span>Deposit</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-muted"
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="h-3.5 w-3.5 text-accent" />
                      <span>Light Mode</span>
                    </>
                  ) : (
                    <>
                      <Moon className="h-3.5 w-3.5 text-accent" />
                      <span>Ash Dark</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => logout().then(() => router.replace('/login'))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs font-medium text-danger hover:bg-danger-soft"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="mt-5 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-text-muted">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayNameDraft(e.target.value)}
                  maxLength={40}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-muted">
                  Bio
                </label>
                <input
                  type="text"
                  value={biography}
                  onChange={(e) => setBiographyDraft(e.target.value)}
                  maxLength={160}
                  placeholder="Short bio…"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                <div className="flex items-center gap-2">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColorDraft(c)}
                      className={`h-6 w-6 rounded-full ${
                        avatarColor === c
                          ? 'ring-2 ring-text-primary ring-offset-2 ring-offset-bg-surface'
                          : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {savingProfile ? 'Saving…' : 'Save Profile'}
                </button>
              </div>
            </form>
          </section>

          {/* Find Friends */}
          <section className="space-y-3 rounded-3xl border border-border-hairline bg-bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                Find People on Rita
              </h2>
              {profile?.username && (
                <button
                  type="button"
                  onClick={handleInviteFriends}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Invite Friends</span>
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search by @username or display name…"
                className="min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary py-2.5 pl-10 pr-3 text-base text-text-primary outline-none focus:border-accent md:text-sm"
              />
            </div>

            {userQuery.trim() && userResults.length > 0 && (
              <div className="space-y-2 pt-1">
                {userResults.map((u) => {
                  const existing = friendships.find(
                    (f) => f.requester_id === u.id || f.recipient_id === u.id
                  );
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-xl border border-border-hairline bg-bg-primary px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          name={u.display_name || u.username}
                          avatarUrl={u.avatar_url}
                          color={u.avatar_color}
                          size="sm"
                        />
                        <div>
                          <div className="text-sm font-medium text-text-primary">
                            {u.display_name || u.username}
                          </div>
                          <div className="text-xs text-text-muted">
                            @{u.username}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startDirectChat(u.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border-hairline bg-bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-accent" />
                          Chat
                        </button>
                        {!existing || existing.status === 'declined' ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleFriendAction('request', { targetUserId: u.id })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        ) : (
                          <span className="text-xs capitalize text-text-muted">
                            {existing.status}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Pending Requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="space-y-3 rounded-3xl border border-border-hairline bg-bg-surface p-6">
              <h2 className="text-sm font-semibold text-text-primary">
                Friend Requests
              </h2>
              <div className="space-y-2">
                {incomingRequests.map((f) => {
                  const other = f.requester;
                  if (!other) return null;
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl border border-border-hairline bg-bg-primary px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          name={other.display_name || other.username}
                          avatarUrl={other.avatar_url}
                          color={other.avatar_color}
                          size="sm"
                        />
                        <div>
                          <div className="text-sm font-medium text-text-primary">
                            {other.display_name || other.username}
                          </div>
                          <div className="text-xs text-text-muted">
                            @{other.username} wants to connect
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleFriendAction('accept', { friendshipId: f.id })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleFriendAction('decline', { friendshipId: f.id })
                          }
                          className="rounded-lg border border-border-hairline p-1.5 text-text-muted hover:text-danger"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {outgoingRequests.map((f) => {
                  const other = f.recipient;
                  if (!other) return null;
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl border border-border-hairline bg-bg-primary px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          name={other.display_name || other.username}
                          avatarUrl={other.avatar_url}
                          color={other.avatar_color}
                          size="sm"
                        />
                        <div>
                          <div className="text-sm font-medium text-text-primary">
                            {other.display_name || other.username}
                          </div>
                          <div className="text-xs text-text-muted">
                            @{other.username} · Request pending
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleFriendAction('remove', { friendshipId: f.id })
                        }
                        className="text-xs text-text-muted hover:text-danger"
                      >
                        Cancel
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Friends / Contacts List */}
          <section className="space-y-3 rounded-3xl border border-border-hairline bg-bg-surface p-6">
            <h2 className="text-sm font-semibold text-text-primary">
              Friends & Contacts ({acceptedFriends.length})
            </h2>
            {acceptedFriends.length === 0 ? (
              <p className="text-xs text-text-muted">
                No contacts yet. Search above by @username to add friends.
              </p>
            ) : (
              <div className="space-y-2">
                {acceptedFriends.map((f) => {
                  const other =
                    f.requester_id === profile?.id ? f.recipient : f.requester;
                  if (!other) return null;
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl border border-border-hairline bg-bg-primary px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          name={other.display_name || other.username}
                          avatarUrl={other.avatar_url}
                          color={other.avatar_color}
                          size="sm"
                        />
                        <div>
                          <div className="text-sm font-medium text-text-primary">
                            {other.display_name || other.username}
                          </div>
                          <div className="text-xs text-text-muted">
                            @{other.username}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startDirectChat(other.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent hover:text-white"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Message
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleFriendAction('remove', { friendshipId: f.id })
                          }
                          className="rounded-lg px-2 py-1.5 text-xs text-text-muted hover:text-danger"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          {/* Security & Self-Custody Wallet Export */}
          <section
            id="security"
            className="space-y-3 rounded-3xl border border-border-hairline bg-bg-surface p-6"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-text-primary">
                Security &amp; Self-Custody
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-text-muted">
              You have full ownership of your embedded Solana wallet. You can export
              its private key through Privy&apos;s isolated security modal to import
              into Phantom or Solflare at any time.
            </p>

            <div className="rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-warning">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>Safety Warning:</strong> Anyone with your private key
                  has full control over your funds. Never share it with anyone,
                  and never paste it into untrusted websites.
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={!ready || !authenticated || !solanaWalletAddress || exporting}
              onClick={async () => {
                if (!solanaWalletAddress) {
                  toast({
                    variant: 'error',
                    title: 'Embedded Solana wallet not ready',
                    description:
                      'Please sign in with an active Privy embedded Solana wallet.',
                  });
                  return;
                }
                setExporting(true);
                try {
                  await exportWallet({ address: solanaWalletAddress });
                } catch (err) {
                  console.error('Privy Solana wallet export failed:', err);
                  toast({
                    variant: 'error',
                    title: 'Could not open Privy key export',
                    description:
                      err instanceof Error
                        ? err.message
                        : 'Please check popups/iframes and try again.',
                  });
                } finally {
                  setExporting(false);
                }
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>
                {exporting ? 'Opening Privy Export…' : 'Export Private Key'}
              </span>
            </button>
          </section>
        </div>
      </div>
      <PrivateDepositSheet
        open={depositOpen}
        onClose={() => setDepositOpen(false)}
      />
    </AppShell>
  );
}
