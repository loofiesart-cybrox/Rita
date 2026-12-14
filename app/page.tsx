import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { HomeSessionRedirect } from '@/components/home/HomeSessionRedirect';
import { FriendsPhones } from '@/components/landing/FriendsPhones';
import { HeroCollage } from '@/components/landing/HeroCollage';
import { RitaLogoMark } from '@/components/landing/LandingArtwork';
import { LandingNav } from '@/components/landing/LandingNav';
import { AmbientTokenField } from '@/components/ui/AmbientTokenField';

const PRODUCT_CHECKLIST = [
  'Private balances & wallets',
  'Usernames, not addresses',
  'Live CoinGecko data in-chat',
  'Invite friends with one link',
] as const;

export default function HomePage() {
  return (
    <div
      id="top"
      className="min-h-[100dvh] overflow-x-clip bg-bg-primary text-text-primary"
    >
      <HomeSessionRedirect />
      <LandingNav />

      <main>
        {/* Hero Section: Full first-screen presence + Asymmetrical Blurred Token Field */}
        <section className="relative flex min-h-[calc(100svh-4.5rem)] items-center overflow-hidden px-4 pt-12 pb-24 sm:px-6 md:py-24 lg:px-8">
          <AmbientTokenField variant="hero" />

          <div className="relative z-10 mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-12 lg:gap-12">
            {/* Left Column: Sharpened Consumer Copy */}
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                Chat. Analyze. Send. Buy.
              </p>

              <h1 className="mt-3 text-[2.5rem] font-extrabold leading-[1.06] tracking-tight text-text-primary sm:text-5xl lg:text-[3.25rem]">
                Stop leaving the chat{' '}
                <span className="text-[#16A34A] dark:text-[#34A873]">
                  to trade.
                </span>
              </h1>

              <p className="mt-5 max-w-md text-base leading-relaxed text-text-muted">
                Talk tokens with friends, check live CoinGecko data, send
                assets, and buy right inside the conversation—without bouncing
                between five different apps.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-cta-bg px-6 py-3 text-sm font-semibold text-cta-fg shadow-sm transition-colors hover:bg-cta-hover"
                >
                  <span>Connect with friends</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <a
                  href="#product"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border-hairline bg-bg-surface px-5 py-2.5 text-sm font-semibold text-text-primary shadow-xs transition-colors hover:bg-bg-muted"
                >
                  See how it works
                </a>
              </div>
            </div>

            {/* Right Column: Structured Floating Conversation Visual */}
            <div className="lg:col-span-7">
              <HeroCollage />
            </div>
          </div>
        </section>

        {/* Section 2: Generous vertical breathing room + Product / Social / Security */}
        <section
          id="product"
          className="scroll-mt-20 border-t border-border-hairline px-4 py-24 sm:px-6 md:py-36 lg:px-8"
        >
          <div className="mx-auto max-w-6xl rounded-3xl border border-border-hairline bg-bg-surface p-6 shadow-[0_24px_64px_-28px_rgba(0,0,0,0.22)] sm:p-8 lg:p-10">
            <div
              id="friends"
              className="grid scroll-mt-24 items-center gap-10 lg:grid-cols-12 lg:gap-10"
            >
              {/* Left Column */}
              <div className="lg:col-span-4">
                <h2 className="text-3xl font-bold leading-tight tracking-tight text-text-primary sm:text-4xl">
                  Bring your circle. Keep wallets private.
                </h2>
                <p className="mt-3.5 text-sm leading-relaxed text-text-muted sm:text-base">
                  Invite friends, start private-by-default group chats, send by
                  @username instead of raw addresses, and buy tokens directly
                  from the thread.
                </p>

                <ul className="mt-6 space-y-3">
                  {PRODUCT_CHECKLIST.map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-2.5 text-sm font-medium text-text-primary"
                    >
                      <CheckCircle2
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-[#16A34A] dark:text-[#34A873]"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-7">
                  <Link
                    href="/login"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-cta-bg px-6 py-3 text-sm font-semibold text-cta-fg shadow-xs transition-colors hover:bg-cta-hover"
                  >
                    <span>Connect with friends</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              {/* Right Column: 3 Structured Phone Mockups */}
              <div className="lg:col-span-8">
                <FriendsPhones />
              </div>
            </div>

            {/* Integrated Compact Security Row (#security anchor) */}
            <div
              id="security"
              className="mt-10 grid scroll-mt-24 gap-5 border-t border-border-hairline pt-8 md:grid-cols-3"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-xs font-semibold text-text-primary">
                    Self-custody with Privy
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                    Export your embedded Solana private key anytime through
                    Privy’s isolated security modal.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Lock className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-xs font-semibold text-text-primary">
                    You confirm every trade
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                    @Rita prepares Jupiter quotes and sends—no transaction signs
                    without your explicit approval.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-xs font-semibold text-text-primary">
                    No raw addresses in chat
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                    Profiles and group chats only show @usernames; balance
                    queries never post to shared feeds.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Single-Row Footer */}
      <footer className="border-t border-border-hairline bg-bg-surface/60 px-4 py-7 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 text-xs text-text-muted sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <RitaLogoMark className="h-7 w-7" />
            <span className="text-sm font-bold text-text-primary">Rita</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-text-primary"
            >
              Market data by CoinGecko
            </a>
            <a
              href="https://www.privy.io"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-text-primary"
            >
              Embedded wallets by Privy
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
