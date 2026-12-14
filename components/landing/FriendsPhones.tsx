import React from 'react';
import {
  ArrowLeftRight,
  BarChart2,
  Coins,
  MessageSquare,
  Search,
  Send,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import {
  DEMO_TOKENS,
  PersonAvatar,
  RitaLogoMark,
  SolanaTokenBadge,
  SparklineChart,
} from './LandingArtwork';

const CAPABILITY_ROWS = [
  {
    icon: BarChart2,
    title: 'Analyze',
    subtitle: 'Live metrics & charts',
  },
  {
    icon: ArrowLeftRight,
    title: 'Compare',
    subtitle: 'Two tokens side by side',
  },
  {
    icon: ShoppingBag,
    title: 'Buy',
    subtitle: 'Jupiter swap quotes in-chat',
  },
  {
    icon: Coins,
    title: 'Sell',
    subtitle: 'Take profit with one tap',
  },
  {
    icon: Send,
    title: 'Send',
    subtitle: 'Pay friends by @username',
  },
  {
    icon: Wallet,
    title: 'Balance',
    subtitle: 'Only visible to you',
  },
  {
    icon: MessageSquare,
    title: 'Discuss',
    subtitle: 'Recap tokens in this chat',
  },
] as const;

export function FriendsPhones() {
  const bonk = DEMO_TOKENS.BONK;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-start lg:gap-4">
      {/* Phone 1: Chats List */}
      <div className="mx-auto w-full max-w-[270px] rounded-[28px] border border-border-hairline bg-bg-primary p-3.5 shadow-[0_18px_46px_-18px_rgba(0,0,0,0.2)] sm:max-w-none">
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-hairline" />

        <div className="flex items-center justify-between px-1">
          <p className="text-sm font-bold text-text-primary">Chats</p>
          <span className="text-[10px] font-medium text-text-muted">9:41</span>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-border-hairline bg-bg-surface px-2.5 py-1.5 text-[11px] text-text-muted">
          <Search className="h-3 w-3 shrink-0" />
          <span>Search chats</span>
        </div>

        <div className="mt-2.5 flex items-center gap-1 text-[10px] font-medium">
          <span className="rounded-full bg-badge-green-bg px-2 py-0.5 font-semibold text-badge-green-text">
            All
          </span>
          <span className="rounded-full px-2 py-0.5 text-text-muted">
            Friends
          </span>
          <span className="rounded-full px-2 py-0.5 text-text-muted">
            Groups
          </span>
          <span className="rounded-full px-2 py-0.5 text-text-muted">Rita</span>
        </div>

        <div className="mt-3 space-y-2.5">
          {[
            {
              name: 'Crypto Crew',
              preview: 'BONK momentum +11.2%...',
              time: '9:42',
              unread: 12,
              isRita: false,
            },
            {
              name: 'Maya',
              preview: 'Sent 5 SOL · Completed',
              time: '9:40',
              unread: 0,
              isRita: false,
            },
            {
              name: 'Jordan',
              preview: 'Check this SOL setup',
              time: '9:35',
              unread: 1,
              isRita: false,
            },
            {
              name: 'Rita',
              preview: 'SOL analysis is ready',
              time: '9:20',
              unread: 1,
              isRita: true,
            },
            {
              name: 'Web3 Builders',
              preview: 'New token thread live',
              time: '9:00',
              unread: 0,
              isRita: false,
            },
          ].map((row) => (
            <div
              key={row.name}
              className="flex items-center justify-between gap-2 rounded-xl px-1 py-0.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                {row.isRita ? (
                  <RitaLogoMark className="h-7 w-7 shrink-0" />
                ) : (
                  <PersonAvatar name={row.name} size="sm" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <p className="truncate text-[11px] font-semibold text-text-primary">
                      {row.name}
                    </p>
                    {row.isRita && (
                      <span className="rounded bg-badge-green-bg px-1 text-[8px] font-bold text-badge-green-text">
                        AI
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-text-muted">
                    {row.preview}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-0.5">
                <span className="text-[9px] text-text-muted tabular-nums">
                  {row.time}
                </span>
                {row.unread > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#16A34A] px-1 text-[9px] font-bold text-white tabular-nums">
                    {row.unread}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Phone 2: Group Chat (Crypto Crew) with analysis + Buy/Send */}
      <div className="mx-auto w-full max-w-[270px] rounded-[28px] border border-border-hairline bg-bg-primary p-3.5 shadow-[0_18px_46px_-18px_rgba(0,0,0,0.2)] sm:-mt-3 sm:max-w-none">
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-hairline" />

        <div className="flex items-center justify-between border-b border-border-hairline pb-2">
          <div className="flex items-center gap-2">
            <PersonAvatar name="Crypto Crew" size="sm" />
            <div>
              <p className="text-xs font-bold text-text-primary">Crypto Crew</p>
              <p className="text-[10px] text-text-muted">42 members</p>
            </div>
          </div>
          <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
        </div>

        <div className="mt-3 space-y-2.5">
          {/* Alex asks about BONK */}
          <div className="rounded-xl border border-border-hairline bg-bg-surface p-2.5">
            <div className="flex items-center gap-1.5">
              <PersonAvatar name="Alex" size="xs" />
              <span className="text-[10px] font-semibold text-text-primary">
                Alex
              </span>
              <span className="ml-auto text-[9px] text-text-muted">9:41</span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-text-muted">
              @Rita analyze $BONK before I ape
            </p>
          </div>

          {/* Rita replies with BONK analysis + Buy/Send action + CoinGecko link */}
          <div className="rounded-xl border border-border-hairline bg-bg-surface p-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <RitaLogoMark className="h-5 w-5 shrink-0" />
                <span className="text-[10px] font-semibold text-text-primary">
                  Rita
                </span>
                <span className="rounded bg-badge-green-bg px-1 text-[8px] font-bold text-badge-green-text">
                  AI
                </span>
              </div>
              <CoinGeckoLink coinId="bonk" compact />
            </div>

            <div className="mt-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <SolanaTokenBadge symbol="BONK" size="sm" />
                <span className="text-[11px] font-bold text-text-primary tabular-nums">
                  {bonk.priceFormatted}
                </span>
              </div>
              <span className="text-[10px] font-semibold text-[#16A34A] dark:text-[#4ADE80] tabular-nums">
                ↑ {bonk.change24h}% (24h)
              </span>
            </div>

            <div className="mt-2 rounded-lg bg-bg-primary p-1.5">
              <SparklineChart
                points={bonk.points}
                changePercent={bonk.change24h}
                height={32}
                idSuffix="friends-phone-bonk"
              />
            </div>

            <div className="mt-2.5 flex items-center gap-1.5">
              <span className="flex-1 rounded-lg bg-cta-bg py-1 text-center text-[10px] font-semibold text-cta-fg">
                Buy $BONK
              </span>
              <span className="flex-1 rounded-lg border border-border-hairline bg-bg-primary py-1 text-center text-[10px] font-semibold text-text-primary">
                Send
              </span>
            </div>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-border-hairline bg-bg-surface px-3 py-1.5 text-[10px] text-text-muted">
          Message...
        </div>
      </div>

      {/* Phone 3: Rita Capabilities Card */}
      <div className="mx-auto w-full max-w-[270px] rounded-[28px] border border-border-hairline bg-bg-primary p-3.5 shadow-[0_18px_46px_-18px_rgba(0,0,0,0.2)] sm:max-w-none">
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-hairline" />

        <div className="flex items-center justify-between border-b border-border-hairline pb-2">
          <div className="flex items-center gap-2">
            <RitaLogoMark className="h-7 w-7 shrink-0" />
            <div>
              <p className="text-xs font-bold text-text-primary">Rita</p>
              <p className="text-[10px] text-text-muted">AI Agent</p>
            </div>
          </div>
          <span className="rounded-full bg-badge-green-bg px-2 py-0.5 text-[9px] font-bold text-badge-green-text">
            AI
          </span>
        </div>

        <p className="mt-2.5 text-xs font-bold text-text-primary">
          What can Rita do?
        </p>

        <div className="mt-2 space-y-2">
          {CAPABILITY_ROWS.map(({ icon: Icon, title, subtitle }) => (
            <div key={title} className="flex items-start gap-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                <Icon className="h-3 w-3" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold leading-tight text-text-primary">
                  {title}
                </p>
                <p className="truncate text-[9px] text-text-muted">{subtitle}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
