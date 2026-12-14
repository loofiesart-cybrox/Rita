'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Search, Users, X } from 'lucide-react';
import { isInsufficientBalanceError } from '@/hooks/useExecuteSolanaTx';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { useToast } from '@/components/shared/ToastProvider';
import { PrivateDepositSheet } from '@/components/wallet/PrivateDepositSheet';
import type {
  ConversationSummary,
  FriendshipRecord,
  PublicProfile,
  TokenSnapshot,
  TransferPreviewMetadata,
  WalletPortfolio,
} from '@/types';

export function NewChatModal({
  open,
  mode,
  onClose,
  onCreated,
}: {
  open: boolean;
  mode: 'private' | 'group';
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const { getAccessToken, profile } = useRitaSession();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open || !profile) return;
    apiFetch<{ friendships: FriendshipRecord[] }>('/api/friends', getAccessToken)
      .then((res) => {
        const accepted = res.friendships
          .filter((f) => f.status === 'accepted')
          .map((f) => (f.requester_id === profile.id ? f.recipient : f.requester))
          .filter((u): u is PublicProfile => Boolean(u));
        setFriends(accepted);
      })
      .catch(() => {});
  }, [open, profile, getAccessToken]);

  useEffect(() => {
    if (!open || !query.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ users: PublicProfile[] }>(
        `/api/users?q=${encodeURIComponent(query.trim())}`,
        getAccessToken
      )
        .then((res) => setSearchResults(res.users))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [open, query, getAccessToken]);

  if (!open) return null;

  const list = query.trim() ? searchResults : friends;

  const startPrivate = async (targetUserId: string) => {
    setCreating(true);
    try {
      const res = await apiFetch<{ conversationId: string }>(
        '/api/conversations',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({ type: 'private', targetUserId }),
        }
      );
      onCreated(res.conversationId);
      onClose();
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to open chat',
      });
    } finally {
      setCreating(false);
    }
  };

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    setCreating(true);
    try {
      const res = await apiFetch<{ conversationId: string }>(
        '/api/conversations',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            type: 'group',
            title: groupTitle.trim(),
            memberUserIds: selectedIds,
          }),
        }
      );
      setGroupTitle('');
      setSelectedIds([]);
      onCreated(res.conversationId);
      onClose();
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to create group',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border-hairline bg-bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-primary">
            {mode === 'private' ? 'New Chat' : 'New Group Chat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'group' && (
          <input
            type="text"
            value={groupTitle}
            onChange={(e) => setGroupTitle(e.target.value)}
            placeholder="Group name (e.g. Solana Friends)"
            maxLength={60}
            className="mt-3 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-sm"
          />
        )}

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by @username or name…"
            className="min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary py-2 pl-8 pr-3 text-base text-text-primary outline-none focus:border-accent md:text-sm"
          />
        </div>

        <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto">
          {list.length === 0 ? (
            <p className="py-6 text-center text-xs text-text-muted">
              {query.trim()
                ? 'No users found'
                : 'Search for a @username or add friends in Profile'}
            </p>
          ) : (
            list.map((u) => {
              const checked = selectedIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={creating}
                  onClick={() => {
                    if (mode === 'private') {
                      startPrivate(u.id);
                    } else {
                      setSelectedIds((prev) =>
                        prev.includes(u.id)
                          ? prev.filter((id) => id !== u.id)
                          : [...prev, u.id]
                      );
                    }
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                    checked
                      ? 'bg-accent-soft text-accent'
                      : 'hover:bg-bg-muted'
                  }`}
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
                      <div className="text-xs text-text-muted">@{u.username}</div>
                    </div>
                  </div>
                  {mode === 'group' && (
                    <span className="text-xs font-medium">
                      {checked ? 'Selected' : 'Add'}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {mode === 'group' && (
          <button
            type="button"
            disabled={creating || !groupTitle.trim()}
            onClick={createGroup}
            className="mt-4 w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {creating ? 'Creating group…' : `Create Group (${selectedIds.length} invited)`}
          </button>
        )}
      </div>
    </div>
  );
}

export function QuickSendModal({
  open,
  conversation,
  onClose,
  onPrepared,
}: {
  open: boolean;
  conversation: ConversationSummary | null;
  onClose: () => void;
  onPrepared: () => void;
}) {
  const { getAccessToken, profile } = useRitaSession();
  const { toast } = useToast();
  const [recipientUsername, setRecipientUsername] = useState('');
  const [amount, setAmount] = useState('0.01');
  const [submitting, setSubmitting] = useState(false);
  const [portfolio, setPortfolio] = useState<WalletPortfolio | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [needsDeposit, setNeedsDeposit] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);

  const loadPortfolio = useCallback(async () => {
    try {
      const res = await apiFetch<{ portfolio: WalletPortfolio }>(
        '/api/wallet',
        getAccessToken
      );
      setPortfolio(res.portfolio);
    } catch {
      // Non-fatal balance hint
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setSendError(null);
      setNeedsDeposit(false);
      void loadPortfolio();
    });
    return () => {
      active = false;
    };
  }, [open, loadPortfolio]);

  const otherMembers = (conversation?.members || [])
    .map((m) => m.profile)
    .filter((p): p is PublicProfile => Boolean(p && p.id !== profile?.id));

  const effectiveRecipient = recipientUsername || otherMembers[0]?.username || '';

  if (!open || !conversation) return null;

  const solBalance =
    portfolio?.holdings.find((h) => h.mint === NATIVE_SOL_MINT)?.uiBalance ??
    null;
  const requestedAmount = Number(amount) || 0;
  const isSendBalanceInsufficient =
    portfolio !== null &&
    (solBalance ?? 0) < requestedAmount + 0.001005;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSendError(null);
    setNeedsDeposit(false);
    try {
      await apiFetch<{ preview: TransferPreviewMetadata }>(
        '/api/transactions/prepare',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'p2p_transfer',
            conversationId: conversation.id,
            postPreviewToChat: true,
            mintAddress: NATIVE_SOL_MINT,
            amount: Number(amount),
            recipientUsername: effectiveRecipient,
          }),
        }
      );
      onPrepared();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transfer failed';
      setSendError(msg);
      setNeedsDeposit(isInsufficientBalanceError(msg));
      toast({
        variant: 'error',
        title: 'Cannot prepare transfer',
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-border-hairline bg-bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-primary">
            Send Crypto in Chat
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-text-muted">
              Recipient @username
            </label>
            {otherMembers.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {otherMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setRecipientUsername(m.username)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      recipientUsername === m.username
                        ? 'bg-accent text-white'
                        : 'bg-bg-muted text-text-primary'
                    }`}
                  >
                    @{m.username}
                  </button>
                ))}
              </div>
            )}
            <input
              type="text"
              value={effectiveRecipient}
              onChange={(e) => setRecipientUsername(e.target.value)}
              placeholder="@username"
              className="mt-2 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-muted">
              Asset
            </label>
            <div className="mt-1.5 flex items-center justify-between rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs">
              <span className="font-semibold text-text-primary">
                SOL (Native Solana)
              </span>
              {solBalance !== null && (
                <span className="text-text-muted tabular-nums">
                  Avail: {solBalance.toFixed(4)} SOL
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-text-muted">
              Amount
            </label>
            <input
              type="number"
              step="any"
              min="0.000001"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary tabular-nums outline-none focus:border-accent md:text-sm"
              required
            />
          </div>

          {sendError && (
            <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
              {sendError}
            </div>
          )}

          {(isSendBalanceInsufficient || needsDeposit) && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs">
              <span className="text-text-muted">Need funds?</span>
              <button
                type="button"
                onClick={() => setDepositOpen(true)}
                className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                <span>Deposit</span>
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !effectiveRecipient.trim()}
            className="w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {submitting ? 'Preparing preview…' : 'Preview Transfer'}
          </button>
        </form>
      </div>
      <PrivateDepositSheet
        open={depositOpen}
        onClose={() => {
          setDepositOpen(false);
          void loadPortfolio();
        }}
      />
    </div>
  );
}

export function ShareTokenModal({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (token: TokenSnapshot) => void;
}) {
  const { getAccessToken } = useRitaSession();
  const [query, setQuery] = useState('');
  const [tokens, setTokens] = useState<TokenSnapshot[]>([]);

  useEffect(() => {
    if (!open) return;
    if (!query.trim()) {
      apiFetch<{ tokens: TokenSnapshot[] }>('/api/tokens/trending', getAccessToken)
        .then((res) => setTokens(res.tokens))
        .catch(() => {});
      return;
    }
    const t = setTimeout(() => {
      apiFetch<{ tokens: TokenSnapshot[] }>(
        `/api/tokens/search?q=${encodeURIComponent(query.trim())}`,
        getAccessToken
      )
        .then((res) => setTokens(res.tokens))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [open, query, getAccessToken]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border-hairline bg-bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-primary">
            Share Token to Chat
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol or Solana mint address…"
            className="min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary py-2 pl-8 pr-3 text-base text-text-primary outline-none focus:border-accent md:text-sm"
          />
        </div>
        <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
          {tokens.map((t) => (
            <button
              key={t.mint}
              type="button"
              onClick={() => {
                onSelect(t);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-bg-muted"
            >
              <div className="flex items-center gap-2.5">
                <TokenLogo logoUrl={t.logoUrl} symbol={t.symbol} size="sm" />
                <div>
                  <div className="text-sm font-semibold text-text-primary">
                    ${t.symbol}
                  </div>
                  <div className="text-xs text-text-muted">{t.name}</div>
                </div>
              </div>
              <span className="text-xs font-medium text-accent">Share</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GroupMembersModal({
  open,
  conversation,
  onClose,
  onUpdated,
}: {
  open: boolean;
  conversation: ConversationSummary | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { getAccessToken, profile } = useRitaSession();
  const { toast } = useToast();
  const [usernameInput, setUsernameInput] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open || !conversation || conversation.type !== 'group') return null;

  const isAdmin = conversation.members.some(
    (m) => m.user_id === profile?.id && m.role === 'admin'
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim()) return;
    setBusy(true);
    try {
      await apiFetch('/api/conversations', getAccessToken, {
        method: 'PATCH',
        body: JSON.stringify({
          conversationId: conversation.id,
          action: 'add_member',
          targetUsername: usernameInput.trim(),
        }),
      });
      setUsernameInput('');
      onUpdated();
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to add member',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (userId: string) => {
    setBusy(true);
    try {
      await apiFetch('/api/conversations', getAccessToken, {
        method: 'PATCH',
        body: JSON.stringify({
          conversationId: conversation.id,
          action: 'remove_member',
          targetUserId: userId,
        }),
      });
      onUpdated();
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to remove member',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-border-hairline bg-bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold text-text-primary">
              {conversation.title || 'Group Members'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 rounded-xl bg-bg-primary p-2.5 text-[11px] text-text-muted">
          Group privacy: Your embedded wallet, balances, and trade previews stay strictly private to you.
        </p>

        {isAdmin && (
          <form onSubmit={handleAdd} className="mt-3 flex gap-2">
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Add @username…"
              className="min-h-[44px] flex-1 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              Add
            </button>
          </form>
        )}

        <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto">
          {conversation.members.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-xl px-2.5 py-2"
            >
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  name={m.profile?.display_name || m.profile?.username || '?'}
                  avatarUrl={m.profile?.avatar_url}
                  color={m.profile?.avatar_color}
                  size="sm"
                />
                <div>
                  <div className="text-xs font-semibold text-text-primary">
                    {m.profile?.display_name || m.profile?.username}
                    {m.role === 'admin' && (
                      <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                        Admin
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-text-muted">
                    @{m.profile?.username}
                  </div>
                </div>
              </div>
              {isAdmin && m.user_id !== profile?.id && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRemove(m.user_id)}
                  className="text-xs font-medium text-danger hover:underline"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
