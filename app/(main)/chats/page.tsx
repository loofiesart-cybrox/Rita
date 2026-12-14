'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Lock,
  MessageSquarePlus,
  Paperclip,
  Reply,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { CANONICAL_BY_SYMBOL } from '@/lib/constants/tokens';
import { getSupabaseBrowser } from '@/lib/database/browser';
import {
  formatPctChange,
  formatRelativeTime,
  formatUsdPrice,
} from '@/lib/format';
import { prepareChatImageUpload } from '@/lib/media/chat-image-resize';
import { sanitizeImageUrl } from '@/lib/security/sanitize';
import {
  extractDroppedTokenTriggers,
  isRitaBalanceCommand,
} from '@/lib/tokens/mentions';
import { AppShell } from '@/components/shared/AppShell';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { useToast } from '@/components/shared/ToastProvider';
import {
  GroupMembersModal,
  NewChatModal,
  QuickSendModal,
  ShareTokenModal,
} from '@/components/messaging/ChatModals';
import { ImageLightbox } from '@/components/messaging/ImageLightbox';
import { ChatTokenCard } from '@/components/tokens/ChatTokenCard';
import { TokenAutopsyModal } from '@/components/tokens/TokenAutopsyModal';
import { TokenCompareOverlay } from '@/components/tokens/TokenCompareOverlay';
import { TokenDashboardOverlay } from '@/components/tokens/TokenDashboardOverlay';
import {
  TokenMentionText,
  type InlineTokenPriceBadge,
} from '@/components/tokens/TokenMentionText';
import { TokenSafetyStrip } from '@/components/tokens/TokenSafetyStrip';
import {
  AgentAnalysisCard,
  AgentBalanceCard,
  AgentCompareCard,
  AgentDiscussedCard,
} from '@/components/agent/AgentCards';
import { PrivateBalanceSheet } from '@/components/agent/PrivateBalanceSheet';
import {
  TxPreviewCard,
  TxReceiptCard,
} from '@/components/transactions/TransactionCards';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type {
  AgentResponseMetadata,
  ChatAttachment,
  ConversationSummary,
  LiveStreamUpdate,
  MessageRecord,
  SwapPreviewMetadata,
  TokenAutopsyReport,
  TokenShareMetadata,
  TokenSnapshot,
  TransactionReceiptMetadata,
  TransferPreviewMetadata,
  WalletPortfolio,
} from '@/types';

export default function ChatsPage() {
  const { getAccessToken, profile, onboarded } = useRitaSession();
  const { toast } = useToast();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('chat');
  });
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageRecord | null>(null);

  // Modals & Overlays
  const [newChatMode, setNewChatMode] = useState<'private' | 'group' | null>(null);
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [membersModalOpen, setMembersModalOpen] = useState(false);
  const [activeTokenMint, setActiveTokenMint] = useState<string | null>(null);
  const [activeTokenSnapshot, setActiveTokenSnapshot] =
    useState<TokenSnapshot | null>(null);
  const [autopsyMint, setAutopsyMint] = useState<string | null>(null);
  const [autopsySnapshot, setAutopsySnapshot] =
    useState<TokenSnapshot | null>(null);
  const [trackedTokens, setTrackedTokens] = useState<
    Record<
      string,
      {
        mint: string;
        symbol: string;
        name: string;
        lastPriceUsd: number | null;
        lastRiskScore?: number;
      }
    >
  >({});
  const [trackedUpdates, setTrackedUpdates] = useState<
    Array<{
      id: string;
      conversationId: string;
      mint: string;
      symbol: string;
      title: string;
      detail: string;
      createdAt: string;
    }>
  >([]);
  const [compareTokenA, setCompareTokenA] = useState<TokenSnapshot | null>(null);
  const [compareTokenB, setCompareTokenB] = useState<TokenSnapshot | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [watchlistedMints, setWatchlistedMints] = useState<string[]>([]);
  const [privateBalanceOpen, setPrivateBalanceOpen] = useState(false);
  const [privateBalanceLoading, setPrivateBalanceLoading] = useState(false);
  const [privateBalanceData, setPrivateBalanceData] =
    useState<WalletPortfolio | null>(null);
  const [privateBalanceText, setPrivateBalanceText] = useState<string | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{
    blob: Blob;
    fileName: string;
    mimeType: string;
    width: number;
    height: number;
    previewUrl: string;
  } | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const prevSelectedIdRef = useRef<string | null>(selectedId);

  // Sync active chat thread with ?chat=<id> so browser/WebView Back returns to the chat list cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const currentParam = url.searchParams.get('chat');

    if (selectedId && currentParam !== selectedId) {
      url.searchParams.set('chat', selectedId);
      if (!prevSelectedIdRef.current) {
        window.history.pushState({ chatId: selectedId }, '', url.toString());
      } else {
        window.history.replaceState({ chatId: selectedId }, '', url.toString());
      }
    } else if (!selectedId && currentParam) {
      url.searchParams.delete('chat');
      window.history.replaceState({}, '', url.toString());
    }
    prevSelectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (e: PopStateEvent) => {
      if ((e.state as { ritaAutopsyModal?: boolean } | null)?.ritaAutopsyModal) {
        return;
      }
      const nextChat = new URLSearchParams(window.location.search).get('chat');
      setSelectedId(nextChat);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    return () => {
      if (pendingMedia?.previewUrl) {
        URL.revokeObjectURL(pendingMedia.previewUrl);
      }
    };
  }, [pendingMedia]);

  const showRitaCommandBar = /(^|\s)@rita\b/i.test(draft);

  const RITA_QUICK_COMMANDS = [
    { label: 'Analyse', template: '@Rita analysis $' },
    { label: 'Compare', template: '@Rita compare $SOL $' },
    { label: 'Buy', template: '@Rita buy $10 of $' },
    { label: 'Sell', template: '@Rita sell 50% of $' },
    { label: 'Send', template: '@Rita send 0.1 SOL to @' },
    { label: 'Balance', template: '@Rita balance' },
    { label: 'Discussed', template: '@Rita discussed' },
  ] as const;

  const loadConversations = useCallback(async () => {
    if (!onboarded) return;
    try {
      const res = await apiFetch<{ conversations: ConversationSummary[] }>(
        '/api/conversations',
        getAccessToken
      );
      setConversations(res.conversations);
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingConvs(false);
    }
  }, [onboarded, getAccessToken]);

  const loadMessages = useCallback(
    async (convId: string, scrollBottom = false) => {
      try {
        const res = await apiFetch<{ messages: MessageRecord[] }>(
          `/api/messages?conversationId=${encodeURIComponent(convId)}`,
          getAccessToken
        );
        setMessages(res.messages);
        if (scrollBottom) {
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
          }, 60);
        }
      } catch {
        // Keep current messages
      } finally {
        setLoadingMsgs(false);
      }
    },
    [getAccessToken]
  );

  const loadWatchlist = useCallback(async () => {
    if (!onboarded) return;
    apiFetch<{ mints: string[] }>('/api/tokens/watchlist', getAccessToken)
      .then((res) => setWatchlistedMints(res.mints))
      .catch(() => {});
  }, [onboarded, getAccessToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      void loadConversations();
      void loadWatchlist();
      if (typeof window !== 'undefined') {
        const paramId = new URLSearchParams(window.location.search).get('c');
        if (paramId) {
          setSelectedId(paramId);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [loadConversations, loadWatchlist]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setLoadingMsgs(true);
      void loadMessages(selectedId, true);
      void loadConversations();
    });
    return () => {
      active = false;
    };
  }, [selectedId, loadMessages, loadConversations]);

  // Supabase Realtime Broadcast + polling safety fallback
  useEffect(() => {
    if (!selectedId || !profile?.id) return;
    const supabase = getSupabaseBrowser();

    const convChannel = supabase
      ? supabase
          .channel(`conversation:${selectedId}`)
          .on('broadcast', { event: 'new_message' }, ({ payload }) => {
            const incoming = (payload as { message?: MessageRecord }).message;
            if (
              !incoming ||
              incoming.conversation_id !== selectedId ||
              (incoming.visible_to_user_id && incoming.visible_to_user_id !== profile.id)
            ) {
              return;
            }
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            );

            // Hydrate 1-hour signed URL when an encrypted/private image arrives over Realtime
            const att = (
              incoming.metadata as { attachment?: ChatAttachment } | undefined
            )?.attachment;
            if (att?.path && !att.signed_url) {
              void apiFetch<{ urls: Record<string, string> }>(
                '/api/chat/media/sign',
                getAccessToken,
                {
                  method: 'POST',
                  body: JSON.stringify({ paths: [att.path] }),
                }
              )
                .then((res) => {
                  const signedUrl = res.urls?.[att.path];
                  if (!signedUrl) return;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === incoming.id
                        ? {
                            ...m,
                            metadata: {
                              ...((m.metadata || {}) as Record<string, unknown>),
                              attachment: { ...att, signed_url: signedUrl },
                            },
                          }
                        : m
                    )
                  );
                })
                .catch(() => {});
            }

            setTimeout(() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 40);
          })
          .subscribe()
      : null;

    const privChannel = supabase
      ? supabase
          .channel(`user:${profile.id}`)
          .on('broadcast', { event: 'private_message' }, ({ payload }) => {
            const incoming = (payload as { message?: MessageRecord }).message;
            if (
              !incoming ||
              incoming.conversation_id !== selectedId ||
              (incoming.visible_to_user_id && incoming.visible_to_user_id !== profile.id)
            ) {
              return;
            }
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            );
            setTimeout(() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 40);
          })
          .subscribe()
      : null;

    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMessages(selectedId, false);
        loadConversations();
      }
    }, 8000);

    return () => {
      clearInterval(poll);
      if (supabase && convChannel) supabase.removeChannel(convChannel);
      if (supabase && privChannel) supabase.removeChannel(privChannel);
    };
  }, [selectedId, profile?.id, loadMessages, loadConversations, getAccessToken]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const getConversationDisplay = (conv: ConversationSummary) => {
    if (conv.type === 'group') {
      return {
        title: conv.title || 'Group Chat',
        subtitle: `${conv.members.length} members`,
        color: '#1F8A5B',
        avatarUrl: null as string | null,
        isGroup: true,
      };
    }
    const other = conv.members.find((m) => m.user_id !== profile?.id)?.profile;
    return {
      title: other?.display_name || other?.username || 'Direct Message',
      subtitle: other ? `@${other.username}` : '',
      color: other?.avatar_color || '#2563EB',
      avatarUrl: other?.avatar_url || null,
      isGroup: false,
    };
  };

  const filteredConversations = conversations.filter((conv) => {
    if (!searchTerm.trim()) return true;
    const d = getConversationDisplay(conv);
    return (
      d.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      d.subtitle.toLowerCase().includes(searchTerm.toLowerCase())
    );
  });

  const totalUnread = conversations.reduce(
    (sum, c) => sum + (c.id === selectedId ? 0 : c.unread_count || 0),
    0
  );

  // Build cached $SYMBOL -> 24h % map from message metadata in the thread
  const tokenBadges = useMemo(() => {
    const map: Record<string, InlineTokenPriceBadge> = {};
    for (const m of messages) {
      const meta = (m.metadata || {}) as Record<string, unknown>;
      if (Array.isArray(meta.tokens)) {
        for (const t of meta.tokens as Array<{
          symbol?: string;
          priceUsd?: number | null;
          change24h?: number | null;
        }>) {
          if (t?.symbol && (t.change24h !== undefined || t.priceUsd !== undefined)) {
            map[t.symbol.toUpperCase()] = {
              priceUsd: t.priceUsd ?? null,
              change24h: t.change24h ?? null,
            };
          }
        }
      }
      if (meta.token && typeof meta.token === 'object') {
        const tok = meta.token as TokenSnapshot;
        if (tok.symbol) {
          map[tok.symbol.toUpperCase()] = {
            priceUsd: tok.priceUsd,
            change24h: tok.change24h,
          };
        }
      }
      if (meta.analysis && typeof meta.analysis === 'object') {
        const an = meta.analysis as {
          symbol?: string;
          priceUsd?: number | null;
          change24h?: number | null;
        };
        if (an.symbol) {
          map[an.symbol.toUpperCase()] = {
            priceUsd: an.priceUsd ?? null,
            change24h: an.change24h ?? null,
          };
        }
      }
    }
    return map;
  }, [messages]);

  const openTokenBySymbol = async (symbol: string) => {
    const canon = CANONICAL_BY_SYMBOL[symbol.toUpperCase()];
    if (canon) {
      setActiveTokenSnapshot(null);
      setActiveTokenMint(canon.mint);
      return;
    }
    try {
      const res = await apiFetch<{ tokens: TokenSnapshot[] }>(
        `/api/tokens/search?q=${encodeURIComponent(symbol)}`,
        getAccessToken
      );
      if (res.tokens[0]) {
        setActiveTokenSnapshot(res.tokens[0]);
        setActiveTokenMint(res.tokens[0].mint);
      } else {
        toast({
          variant: 'info',
          title: `Could not resolve $${symbol} on Solana`,
        });
      }
    } catch {
      toast({ variant: 'error', title: `Failed to look up $${symbol}` });
    }
  };

  const openTokenByMint = (mint: string, snap?: TokenSnapshot) => {
    setActiveTokenSnapshot(snap || null);
    setActiveTokenMint(mint);
  };

  const openAutopsyByMint = (mint: string, snap?: TokenSnapshot) => {
    setAutopsySnapshot(snap || null);
    setAutopsyMint(mint);
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem('rita_tracked_tokens');
      if (raw) {
        setTrackedTokens(JSON.parse(raw));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTrackToken = useCallback(
    (token: TokenSnapshot, report?: TokenAutopsyReport | null) => {
      setTrackedTokens((prev) => {
        const next = { ...prev };
        if (next[token.mint]) {
          delete next[token.mint];
          toast({
            variant: 'info',
            title: `Stopped tracking $${token.symbol}`,
          });
        } else {
          next[token.mint] = {
            mint: token.mint,
            symbol: token.symbol,
            name: token.name,
            lastPriceUsd: token.priceUsd ?? null,
            lastRiskScore: report?.risk.score,
          };
          if (selectedId) {
            setTrackedUpdates((u) => [
              ...u,
              {
                id: `track-${token.mint}-${Date.now()}`,
                conversationId: selectedId,
                mint: token.mint,
                symbol: token.symbol,
                title: `Tracking $${token.symbol} Intelligence`,
                detail: `Live updates enabled${
                  report
                    ? ` · Risk ${report.risk.tier} (${report.risk.score}/100)`
                    : ''
                } · Price ${formatUsdPrice(token.priceUsd)}`,
                createdAt: new Date().toISOString(),
              },
            ]);
          }
          toast({
            variant: 'success',
            title: `Tracking $${token.symbol} — updates will appear in chat`,
          });
        }
        try {
          localStorage.setItem('rita_tracked_tokens', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [selectedId, toast]
  );

  // Stream live updates for tracked tokens while viewing a conversation
  const trackedMintsKey = useMemo(
    () => Object.keys(trackedTokens).sort().join(','),
    [trackedTokens]
  );

  useEffect(() => {
    if (!selectedId || !trackedMintsKey) return;
    const mints = trackedMintsKey.split(',').filter(Boolean).slice(0, 3);
    const controllers = mints.map(() => new AbortController());
    let active = true;

    mints.forEach(async (mint, idx) => {
      try {
        const token = await getAccessToken();
        if (!token || !active) return;
        const res = await fetch(
          `/api/tokens/${encodeURIComponent(mint)}/stream`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controllers[idx].signal,
          }
        );
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split('\n\n');
          buf = frames.pop() || '';
          for (const frame of frames) {
            const line = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(6)) as LiveStreamUpdate;
              const newPx = evt.data.priceUsd;
              if (typeof newPx === 'number' && Number.isFinite(newPx)) {
                setTrackedTokens((prev) => {
                  const item = prev[mint];
                  if (!item) return prev;
                  const oldPx = item.lastPriceUsd;
                  if (
                    oldPx &&
                    oldPx > 0 &&
                    Math.abs((newPx - oldPx) / oldPx) >= 0.03
                  ) {
                    const pct = ((newPx - oldPx) / oldPx) * 100;
                    setTrackedUpdates((u) => [
                      ...u.slice(-19),
                      {
                        id: `upd-${mint}-${Date.now()}`,
                        conversationId: selectedId,
                        mint,
                        symbol: item.symbol,
                        title: `$${item.symbol} ${pct >= 0 ? 'surged' : 'dropped'} ${formatPctChange(pct)}`,
                        detail: `Live price moved from ${formatUsdPrice(oldPx)} to ${formatUsdPrice(newPx)} (${evt.source})`,
                        createdAt: evt.timestamp,
                      },
                    ]);
                    const next = {
                      ...prev,
                      [mint]: { ...item, lastPriceUsd: newPx },
                    };
                    try {
                      localStorage.setItem(
                        'rita_tracked_tokens',
                        JSON.stringify(next)
                      );
                    } catch {
                      // ignore
                    }
                    return next;
                  }
                  return prev;
                });
              }
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore aborted stream
      }
    });

    return () => {
      active = false;
      controllers.forEach((c) => c.abort());
    };
  }, [selectedId, trackedMintsKey, getAccessToken]);

  const openPrivateBalance = async (convId: string, prompt = '@Rita balance') => {
    setPrivateBalanceOpen(true);
    setPrivateBalanceLoading(true);
    setPrivateBalanceText(null);
    try {
      const res = await apiFetch<{
        ephemeral?: boolean;
        type?: string;
        balance?: WalletPortfolio | null;
        replyText?: string;
      }>('/api/agent', getAccessToken, {
        method: 'POST',
        body: JSON.stringify({
          conversationId: convId,
          prompt,
        }),
      });
      setPrivateBalanceData(res.balance ?? null);
      setPrivateBalanceText(res.replyText ?? null);
    } catch (err) {
      setPrivateBalanceOpen(false);
      toast({
        variant: 'error',
        title:
          err instanceof Error ? err.message : 'Unable to fetch private balance',
      });
    } finally {
      setPrivateBalanceLoading(false);
    }
  };

  const handleMediaSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPreparingMedia(true);
    try {
      const prepared = await prepareChatImageUpload(file);
      const previewUrl = URL.createObjectURL(prepared.blob);
      setPendingMedia({ ...prepared, previewUrl });
    } catch (err) {
      toast({
        variant: 'error',
        title:
          err instanceof Error ? err.message : 'Unable to prepare image upload',
      });
    } finally {
      setPreparingMedia(false);
    }
  };

  const sendTextDirect = async (textToSend: string) => {
    const text = textToSend.trim();
    const mediaToUpload = pendingMedia;
    if (!selectedId || (!text && !mediaToUpload) || sending) return;
    setDraft('');

    // Keep @Rita balance prompts and results strictly off shared chat & Realtime
    if (!mediaToUpload && isRitaBalanceCommand(text)) {
      await openPrivateBalance(selectedId, text);
      return;
    }

    setSending(true);
    try {
      let attachmentPayload:
        | {
            path: string;
            mime_type: string;
            width: number | null;
            height: number | null;
          }
        | undefined;

      if (mediaToUpload) {
        const formData = new FormData();
        formData.append('conversation_id', selectedId);
        formData.append('file', mediaToUpload.blob, mediaToUpload.fileName);
        const uploaded = await apiFetch<{
          path: string;
          mime_type: string;
          width: number | null;
          height: number | null;
          signed_url: string;
        }>('/api/chat/media', getAccessToken, {
          method: 'POST',
          body: formData,
        });
        attachmentPayload = {
          path: uploaded.path,
          mime_type: uploaded.mime_type,
          width: uploaded.width ?? mediaToUpload.width,
          height: uploaded.height ?? mediaToUpload.height,
        };
      }

      const res = await apiFetch<{
        ephemeral?: boolean;
        type?: string;
        balance?: WalletPortfolio | null;
        replyText?: string;
        message: MessageRecord | null;
        agentMessage?: MessageRecord | null;
      }>('/api/messages', getAccessToken, {
        method: 'POST',
        body: JSON.stringify({
          conversationId: selectedId,
          messageType: 'text',
          content: text,
          ...(attachmentPayload
            ? { metadata: { attachment: attachmentPayload } }
            : {}),
          replyToMessageId: replyTo?.id || null,
        }),
      });
      setReplyTo(null);
      setPendingMedia(null);

      if (res.ephemeral && res.type === 'private_balance') {
        setPrivateBalanceData(res.balance ?? null);
        setPrivateBalanceText(res.replyText ?? null);
        setPrivateBalanceLoading(false);
        setPrivateBalanceOpen(true);
      }

      if (res.message || res.agentMessage) {
        setMessages((prev) => {
          const next = [...prev];
          if (res.message && !next.some((m) => m.id === res.message!.id)) {
            next.push(res.message);
          }
          if (
            res.agentMessage &&
            (!res.agentMessage.visible_to_user_id ||
              res.agentMessage.visible_to_user_id === profile?.id) &&
            !next.some((m) => m.id === res.agentMessage!.id)
          ) {
            next.push(res.agentMessage);
          }
          return next;
        });

        // Dual-trigger: dropping a contract address (CA) immediately opens the full Autopsy modal
        const droppedTriggers = extractDroppedTokenTriggers(text);
        if (droppedTriggers.mints.length > 0) {
          const droppedMint = droppedTriggers.mints[0];
          const msgMeta = (res.message?.metadata || {}) as {
            tokens?: Array<TokenSnapshot & { triggerType?: string }>;
          };
          const matchedToken = msgMeta.tokens?.find(
            (t) => t.mint === droppedMint
          );
          openAutopsyByMint(droppedMint, matchedToken || undefined);
        }

        loadConversations();
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 50);
      }
    } catch (err) {
      setDraft(text);
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to send message',
      });
    } finally {
      setSending(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendTextDirect(draft);
  };

  const handleShareTokenToChat = async (token: TokenSnapshot) => {
    if (!selectedId) return;
    try {
      const res = await apiFetch<{ message: MessageRecord }>(
        '/api/messages',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            conversationId: selectedId,
            messageType: 'token_share',
            content: `Shared $${token.symbol} (${token.name})`,
            metadata: { kind: 'token_share', token },
          }),
        }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setActiveTokenMint(null);
      loadConversations();
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Failed to share token',
      });
    }
  };

  return (
    <AppShell unreadCount={totalUnread}>
      <div className="flex h-full w-full overflow-hidden">
        {/* Left Conversation List */}
        <section
          className={`flex h-full w-full flex-col border-r border-border-hairline bg-bg-surface md:w-80 lg:w-88 ${
            selectedId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between border-b border-border-hairline px-4 py-3.5">
            <h1 className="text-lg font-semibold text-text-primary">Chats</h1>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setNewChatMode('private')}
                className="inline-flex items-center gap-1 rounded-xl border border-border-hairline bg-bg-primary px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-muted"
                title="New direct chat"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-accent" />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('group')}
                className="inline-flex items-center gap-1 rounded-xl border border-border-hairline bg-bg-primary px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-muted"
                title="New group chat"
              >
                <Users className="h-3.5 w-3.5 text-accent" />
                <span>Group</span>
              </button>
            </div>
          </div>

          <div className="px-3 py-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search chats…"
                className="min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary py-2 pl-8 pr-3 text-base text-text-primary outline-none focus:border-accent md:text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-4">
            {loadingConvs ? (
              <div className="space-y-2 px-2 py-3">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-xl bg-bg-muted/60"
                  />
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="mx-2 mt-6 rounded-2xl border border-border-hairline bg-bg-primary p-5 text-center">
                <p className="text-sm font-medium text-text-primary">
                  No conversations yet
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  Start a direct chat or group to talk tokens and message @Rita.
                </p>
                <button
                  type="button"
                  onClick={() => setNewChatMode('private')}
                  className="mt-3 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  Start a Chat
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredConversations.map((conv) => {
                  const d = getConversationDisplay(conv);
                  const active = conv.id === selectedId;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => setSelectedId(conv.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        active ? 'bg-accent-soft' : 'hover:bg-bg-muted/70'
                      }`}
                    >
                      <UserAvatar
                        name={d.title}
                        avatarUrl={d.avatarUrl}
                        color={d.color}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-text-primary">
                            {d.title}
                          </span>
                          {conv.last_message && (
                            <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                              {formatRelativeTime(conv.last_message.created_at)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate text-xs text-text-muted">
                            {conv.last_message?.content ||
                              ((
                                conv.last_message?.metadata as
                                  | { attachment?: ChatAttachment }
                                  | undefined
                              )?.attachment
                                ? 'Sent a photo'
                                : d.subtitle)}
                          </span>
                          {conv.unread_count > 0 && !active && (
                            <span className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                              {conv.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Active Thread */}
        <section
          className={`flex h-full min-w-0 flex-1 flex-col overflow-x-hidden bg-bg-primary ${
            selectedId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeConversation ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <UserAvatar name="Rita" isBot size="lg" />
              <h2 className="mt-4 text-base font-semibold text-text-primary">
                Select a conversation
              </h2>
              <p className="mt-1 max-w-xs text-xs text-text-muted">
                Share $SOL or $BONK, ask @Rita for market insights, or send crypto to
                friends seamlessly.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <header className="flex items-center justify-between border-b border-border-hairline bg-bg-surface px-3 py-2.5 md:px-4 md:py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted md:hidden"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <UserAvatar
                    name={getConversationDisplay(activeConversation).title}
                    avatarUrl={getConversationDisplay(activeConversation).avatarUrl}
                    color={getConversationDisplay(activeConversation).color}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-text-primary">
                      {getConversationDisplay(activeConversation).title}
                    </h2>
                    <p className="truncate text-[11px] text-text-muted">
                      {getConversationDisplay(activeConversation).subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {activeConversation.type === 'group' && (
                    <button
                      type="button"
                      onClick={() => setMembersModalOpen(true)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-muted"
                    >
                      <Users className="h-3.5 w-3.5 text-accent" />
                      <span className="hidden sm:inline">Members</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSendModalOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
                  >
                    <Coins className="h-3.5 w-3.5" />
                    <span>Send</span>
                  </button>
                </div>
              </header>

              {/* Message Stream */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {loadingMsgs && messages.length === 0 ? (
                  <div className="space-y-3 py-4">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className={`h-14 w-3/4 animate-pulse rounded-2xl bg-bg-surface ${
                          i % 2 === 0 ? 'ml-auto' : ''
                        }`}
                      />
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="mx-auto mt-8 max-w-md rounded-2xl border border-border-hairline bg-bg-surface p-5 text-center">
                    <div className="flex justify-center">
                      <UserAvatar name="Rita" isBot size="md" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-text-primary">
                      Start the conversation or tap a prompt for @Rita
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      Mention any $TICKER or Solana token mint directly in chat.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {[
                        { label: 'Analyse $SOL', prompt: '@Rita analysis $SOL' },
                        {
                          label: 'Compare $SOL $BONK',
                          prompt: '@Rita compare $SOL $BONK',
                        },
                        { label: 'Show balance', prompt: '@Rita balance' },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          disabled={sending}
                          onClick={() => void sendTextDirect(chip.prompt)}
                          className="min-h-[44px] rounded-full border border-border-hairline bg-bg-primary px-3.5 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages
                    .filter(
                      (msg) =>
                        !msg.visible_to_user_id ||
                        msg.visible_to_user_id === profile?.id
                    )
                    .map((msg) => {
                    const isOwn = msg.sender_id === profile?.id;
                    const isRita = msg.sender_id === null;
                    const isPrivateOnly = Boolean(msg.visible_to_user_id);

                    const meta = (msg.metadata || {}) as Record<string, unknown>;
                    const tokenShare =
                      msg.message_type === 'token_share'
                        ? (meta as unknown as TokenShareMetadata).token
                        : undefined;
                    const agentMeta =
                      msg.message_type === 'agent_response'
                        ? (meta as unknown as AgentResponseMetadata)
                        : undefined;
                    const previewMeta =
                      msg.message_type === 'tx_preview'
                        ? (meta as unknown as
                            | SwapPreviewMetadata
                            | TransferPreviewMetadata)
                        : undefined;
                    const receiptMeta =
                      msg.message_type === 'tx_receipt'
                        ? (meta as unknown as TransactionReceiptMetadata)
                        : undefined;
                    const attachmentMeta = meta.attachment as
                      | ChatAttachment
                      | undefined;
                    const safeAttachmentUrl = sanitizeImageUrl(
                      attachmentMeta?.signed_url
                    );

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isOwn ? 'items-end' : 'items-start'
                        }`}
                      >
                        {!isOwn && (
                          <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-text-muted">
                            <UserAvatar
                              name={
                                isRita
                                  ? 'Rita'
                                  : msg.sender?.display_name ||
                                    msg.sender?.username ||
                                    'user'
                              }
                              avatarUrl={msg.sender?.avatar_url}
                              color={msg.sender?.avatar_color}
                              isBot={isRita}
                              size="xs"
                            />
                            <span className="font-semibold text-text-primary">
                              {isRita
                                ? '@Rita'
                                : `@${msg.sender?.username || 'user'}`}
                            </span>
                            {isPrivateOnly && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-bg-muted px-1.5 py-0.5 text-[10px] text-text-muted">
                                <Lock className="h-2.5 w-2.5" />
                                Only visible to you
                              </span>
                            )}
                          </div>
                        )}

                        <div
                          className={`group relative max-w-[85%] min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2.5 text-sm sm:max-w-[72%] ${
                            isOwn
                              ? 'bg-accent text-white'
                              : isRita
                              ? 'border border-border-hairline bg-bg-surface text-text-primary'
                              : 'border border-border-hairline bg-bg-surface text-text-primary'
                          }`}
                        >
                          {msg.reply_to && (
                            <div
                              className={`mb-1.5 rounded-lg border-l-2 px-2 py-1 text-xs ${
                                isOwn
                                  ? 'border-white/50 bg-white/10 text-white/90'
                                  : 'border-accent bg-bg-muted text-text-muted'
                              }`}
                            >
                              <span className="font-semibold">
                                {msg.reply_to.sender_username
                                  ? `@${msg.reply_to.sender_username}`
                                  : '@Rita'}
                                :{' '}
                              </span>
                              <span className="line-clamp-1">
                                {msg.reply_to.content}
                              </span>
                            </div>
                          )}

                          {attachmentMeta && (
                            <div className={msg.content ? 'mb-2' : ''}>
                              {safeAttachmentUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setLightboxSrc(safeAttachmentUrl)}
                                  className="block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-accent"
                                  aria-label="Open full image preview"
                                >
                                  <img
                                    src={safeAttachmentUrl}
                                    alt={msg.content || 'Shared chat image'}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="max-h-72 w-full max-w-[260px] rounded-xl object-cover"
                                  />
                                </button>
                              ) : (
                                <div className="h-36 w-48 animate-pulse rounded-xl bg-bg-muted" />
                              )}
                            </div>
                          )}

                          {msg.content && (
                            <TokenMentionText
                              text={msg.content}
                              isOwnMessage={isOwn}
                              tokenBadges={tokenBadges}
                              onSelectSymbol={openTokenBySymbol}
                              onSelectMint={(mint) => openAutopsyByMint(mint)}
                            />
                          )}

                          {/* Lightweight Token Cards for dropped symbols in chat */}
                          {!tokenShare &&
                            !agentMeta?.token &&
                            Array.isArray(meta.tokens) &&
                            (
                              meta.tokens as Array<
                                TokenSnapshot & { triggerType?: 'symbol' | 'ca' }
                              >
                            )
                              .filter((t) => t?.mint && t.triggerType !== 'ca')
                              .map((tok) => (
                                <ChatTokenCard
                                  key={tok.mint}
                                  token={{
                                    ...tok,
                                    network: 'solana',
                                    decimals: tok.decimals ?? null,
                                    lastUpdated:
                                      tok.lastUpdated || msg.created_at,
                                  }}
                                  isOwnMessage={isOwn}
                                  onTrade={(t) => openTokenByMint(t.mint, t)}
                                  onOpenAutopsy={openAutopsyByMint}
                                />
                              ))}

                          {/* Shared Token Card */}
                          {tokenShare && (
                            <div className="mt-2 w-full min-w-0 rounded-xl border border-border-hairline bg-bg-primary p-2.5 text-text-primary transition-colors hover:border-accent">
                              <button
                                type="button"
                                onClick={() =>
                                  openTokenByMint(tokenShare.mint, tokenShare)
                                }
                                className="flex w-full items-center justify-between gap-3 text-left"
                              >
                                <div className="flex items-center gap-2.5">
                                  <TokenLogo
                                    logoUrl={tokenShare.logoUrl}
                                    symbol={tokenShare.symbol}
                                    size="sm"
                                    isNsfw={tokenShare.isNsfw}
                                  />
                                  <div>
                                    <div className="text-xs font-semibold">
                                      ${tokenShare.symbol}
                                    </div>
                                    <div className="text-[11px] text-text-muted">
                                      {tokenShare.name}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right tabular-nums">
                                  <div className="text-xs font-semibold">
                                    {formatUsdPrice(tokenShare.priceUsd)}
                                  </div>
                                  <div
                                    className={`text-[11px] font-medium ${
                                      (tokenShare.change24h ?? 0) >= 0
                                        ? 'text-accent'
                                        : 'text-danger'
                                    }`}
                                  >
                                    {formatPctChange(tokenShare.change24h)}
                                  </div>
                                </div>
                              </button>
                              <div className="mt-2 flex items-center justify-between gap-2 border-t border-border-hairline pt-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAutopsyByMint(tokenShare.mint, tokenShare)
                                  }
                                  className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-all hover:brightness-110"
                                >
                                  Autopsy
                                </button>
                                <CoinGeckoLink
                                  coinId={tokenShare.coingeckoId}
                                  mintAddress={tokenShare.mint}
                                />
                              </div>
                            </div>
                          )}

                          {/* Rich @Rita Cards */}
                          {agentMeta?.analysis ? (
                            <AgentAnalysisCard
                              token={agentMeta.token}
                              analysis={agentMeta.analysis}
                              onOpenToken={openTokenByMint}
                              onCompare={(tok) => {
                                setCompareTokenA(tok);
                                setCompareTokenB(null);
                                setCompareOpen(true);
                              }}
                            />
                          ) : agentMeta?.token ? (
                            <div className="mt-2 w-full min-w-0 space-y-2 rounded-xl border border-border-hairline bg-bg-primary p-2.5 transition-colors hover:border-accent">
                              <button
                                type="button"
                                onClick={() =>
                                  openTokenByMint(
                                    agentMeta.token!.mint,
                                    agentMeta.token
                                  )
                                }
                                className="flex w-full items-center justify-between gap-3 text-left"
                              >
                                <div className="flex items-center gap-2">
                                  <TokenLogo
                                    logoUrl={agentMeta.token.logoUrl}
                                    symbol={agentMeta.token.symbol}
                                    size="sm"
                                    isNsfw={agentMeta.token.isNsfw}
                                  />
                                  <div>
                                    <div className="text-xs font-semibold text-text-primary">
                                      {agentMeta.token.name} ($
                                      {agentMeta.token.symbol})
                                    </div>
                                    <div className="text-[11px] text-text-muted">
                                      Tap for full chart & trade
                                    </div>
                                  </div>
                                </div>
                                <span className="text-xs font-semibold text-accent tabular-nums">
                                  {formatUsdPrice(agentMeta.token.priceUsd)}
                                </span>
                              </button>
                              <TokenSafetyStrip
                                gtVerified={agentMeta.token.gtVerified}
                                top10HoldersPct={agentMeta.token.top10HoldersPct}
                                launchpadDetails={agentMeta.token.launchpadDetails}
                                isBondingCurve={agentMeta.token.isBondingCurve}
                              />
                              <div className="flex justify-end border-t border-border-hairline pt-1.5">
                                <CoinGeckoLink
                                  coinId={agentMeta.token.coingeckoId}
                                  mintAddress={agentMeta.token.mint}
                                />
                              </div>
                            </div>
                          ) : null}

                          {agentMeta?.balances && (
                            <AgentBalanceCard
                              balances={agentMeta.balances}
                              onOpenToken={(mint) => openTokenByMint(mint)}
                            />
                          )}

                          {agentMeta?.comparison && (
                            <AgentCompareCard
                              comparison={agentMeta.comparison}
                              onOpenToken={openTokenByMint}
                              onOpenFullCompare={(a, b) => {
                                setCompareTokenA(a);
                                setCompareTokenB(b);
                                setCompareOpen(true);
                              }}
                            />
                          )}

                          {agentMeta?.discussedTokens && (
                            <AgentDiscussedCard
                              items={agentMeta.discussedTokens}
                              onOpenToken={(mint) => openTokenByMint(mint)}
                            />
                          )}

                          {/* Interactive Transaction Preview Card */}
                          {previewMeta && (
                            <TxPreviewCard
                              preview={previewMeta}
                              conversationId={activeConversation.id}
                              onConfirmed={(receipt) => {
                                if (receipt) {
                                  setMessages((prev) =>
                                    prev.some((m) => m.id === receipt.id)
                                      ? prev
                                      : [...prev, receipt]
                                  );
                                }
                                loadMessages(activeConversation.id, false);
                              }}
                            />
                          )}

                          {/* Verified Transaction Receipt Card */}
                          {receiptMeta && <TxReceiptCard receipt={receiptMeta} />}

                          <div
                            className={`mt-1 flex items-center justify-between gap-3 text-[10px] tabular-nums ${
                              isOwn ? 'text-white/75' : 'text-text-muted'
                            }`}
                          >
                            <span>
                              {new Date(msg.created_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              className="opacity-0 transition-opacity group-hover:opacity-100"
                              title="Reply"
                            >
                              <Reply className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                {trackedUpdates
                  .filter((u) => u.conversationId === selectedId)
                  .map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary">
                          {u.title}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          {u.detail}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAutopsyByMint(u.mint)}
                        className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        Autopsy
                      </button>
                    </div>
                  ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <div className="relative border-t border-border-hairline bg-bg-surface px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:px-4 md:py-3">
                {showRitaCommandBar && (
                  <div className="mb-2.5 flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-border-hairline bg-bg-primary px-2.5 py-1.5">
                    <UserAvatar name="Rita" isBot size="xs" />
                    {RITA_QUICK_COMMANDS.map((cmd) => (
                      <button
                        key={cmd.label}
                        type="button"
                        onClick={() => {
                          if (cmd.label === 'Balance' && selectedId) {
                            setDraft('');
                            void openPrivateBalance(selectedId);
                            return;
                          }
                          setDraft(cmd.template);
                          composerInputRef.current?.focus();
                        }}
                        className="min-h-[44px] shrink-0 rounded-full border border-border-hairline bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-accent hover:text-accent"
                      >
                        {cmd.label}
                      </button>
                    ))}
                  </div>
                )}

                {replyTo && (
                  <div className="mb-2 flex items-center justify-between rounded-xl bg-bg-primary px-3 py-1.5 text-xs">
                    <span className="truncate text-text-muted">
                      Replying to{' '}
                      <span className="font-semibold text-text-primary">
                        {replyTo.sender?.username
                          ? `@${replyTo.sender.username}`
                          : '@Rita'}
                      </span>
                      : {replyTo.content}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="ml-2 flex min-h-[36px] min-w-[36px] items-center justify-center text-text-muted hover:text-text-primary"
                      aria-label="Cancel reply"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {pendingMedia && (
                  <div className="mb-2 flex items-center gap-3 rounded-2xl border border-border-hairline bg-bg-primary p-2">
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-border-hairline bg-bg-surface">
                      <img
                        src={pendingMedia.previewUrl}
                        alt="Pending attachment"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="truncate font-medium text-text-primary">
                        Photo ready to send
                      </div>
                      <div className="text-[11px] text-text-muted tabular-nums">
                        {pendingMedia.width}×{pendingMedia.height}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingMedia(null)}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
                      aria-label="Remove attached photo"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendMessage} className="flex w-full min-w-0 items-center gap-1 sm:gap-1.5 md:gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) =>
                        prev.toLowerCase().startsWith('@rita')
                          ? prev
                          : `@Rita ${prev}`
                      );
                      composerInputRef.current?.focus();
                    }}
                    className="min-h-[40px] shrink-0 rounded-xl border border-border-hairline bg-bg-primary px-2 py-2 text-[11px] font-semibold text-accent hover:bg-accent-soft sm:min-h-[44px] sm:px-2.5 sm:text-xs"
                    title="Invoke @Rita assistant"
                  >
                    @Rita
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    className="min-h-[40px] shrink-0 rounded-xl border border-border-hairline bg-bg-primary px-2 py-2 text-[11px] font-medium text-text-muted hover:bg-bg-muted hover:text-text-primary sm:min-h-[44px] sm:px-2.5 sm:text-xs"
                    title="Share a token card"
                  >
                    $Token
                  </button>
                  <button
                    type="button"
                    disabled={preparingMedia || sending}
                    onClick={() => mediaInputRef.current?.click()}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-hairline bg-bg-primary text-text-muted transition-colors hover:bg-bg-muted hover:text-text-primary disabled:opacity-50 sm:h-11 sm:w-11"
                    title="Attach photo"
                    aria-label="Attach photo"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />

                  <input
                    ref={composerInputRef}
                    type="text"
                    maxLength={1000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      pendingMedia ? 'Add a caption (optional)…' : 'Message, $SOL, or @Rita…'
                    }
                    className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent sm:min-h-[44px] sm:px-3.5 md:text-sm"
                  />

                  <button
                    type="submit"
                    disabled={sending || preparingMedia || (!draft.trim() && !pendingMedia)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-hover disabled:opacity-50 sm:h-11 sm:w-11"
                    aria-label="Send message"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Contextual Token Overlay (preserves chat scroll position underneath) */}
      <TokenDashboardOverlay
        mint={activeTokenMint}
        initialToken={activeTokenSnapshot}
        conversationId={selectedId}
        watchlistedMints={watchlistedMints}
        onWatchlistChanged={loadWatchlist}
        onClose={() => setActiveTokenMint(null)}
        onCompare={(tok) => {
          setCompareTokenA(tok);
          setCompareOpen(true);
        }}
        onShareToChat={selectedId ? handleShareTokenToChat : undefined}
      />

      <TokenAutopsyModal
        mint={autopsyMint}
        initialToken={autopsySnapshot}
        isTracked={Boolean(autopsyMint && trackedTokens[autopsyMint])}
        onToggleTrack={toggleTrackToken}
        onTrade={(tok) => openTokenByMint(tok.mint, tok)}
        onClose={() => setAutopsyMint(null)}
      />

      <TokenCompareOverlay
        open={compareOpen}
        initialTokenA={compareTokenA}
        initialTokenB={compareTokenB}
        onClose={() => setCompareOpen(false)}
      />

      <NewChatModal
        open={newChatMode !== null}
        mode={newChatMode || 'private'}
        onClose={() => setNewChatMode(null)}
        onCreated={(cid) => {
          setSelectedId(cid);
          loadConversations();
        }}
      />

      <QuickSendModal
        open={sendModalOpen}
        conversation={activeConversation}
        onClose={() => setSendModalOpen(false)}
        onPrepared={() => {
          if (selectedId) loadMessages(selectedId, true);
        }}
      />

      <ShareTokenModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        onSelect={handleShareTokenToChat}
      />

      <GroupMembersModal
        open={membersModalOpen}
        conversation={activeConversation}
        onClose={() => setMembersModalOpen(false)}
        onUpdated={loadConversations}
      />

      <PrivateBalanceSheet
        open={privateBalanceOpen}
        loading={privateBalanceLoading}
        portfolio={privateBalanceData}
        summaryText={privateBalanceText}
        onClose={() => setPrivateBalanceOpen(false)}
      />

      <ImageLightbox
        src={lightboxSrc}
        onClose={() => setLightboxSrc(null)}
      />
    </AppShell>
  );
}
