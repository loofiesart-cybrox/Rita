'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { RitaLogoMark } from './LandingArtwork';

const NAV_LINKS = [
  { label: 'Product', href: '#product' },
  { label: 'Friends', href: '#friends' },
  { label: 'Security', href: '#security' },
] as const;

export function LandingNav() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleAnchorClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) => {
    const id = href.replace('#', '');
    const target = document.getElementById(id);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border-hairline/80 bg-bg-primary/90 backdrop-blur-md">
      <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Rita mark + wordmark */}
        <a
          href="#top"
          className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <RitaLogoMark className="h-9 w-9 shadow-xs" />
          <span className="text-xl font-bold tracking-tight text-text-primary">
            Rita
          </span>
        </a>

        {/* Center: Minimal smooth-scroll anchors */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-8 md:flex"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleAnchorClick(e, item.href)}
              className="text-sm font-medium text-text-muted transition-colors hover:text-text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right: Adaptive high-contrast CTA routing directly to /login */}
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden min-h-[40px] items-center justify-center rounded-xl bg-cta-bg px-4 py-2 text-xs font-semibold text-cta-fg shadow-xs transition-colors hover:bg-cta-hover sm:inline-flex"
          >
            Connect with friends
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-hairline bg-bg-surface text-text-primary transition-colors hover:bg-bg-muted md:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile menu drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-border-hairline bg-bg-surface px-4 pb-5 pt-3 shadow-lg md:hidden">
          <nav
            aria-label="Mobile navigation"
            className="flex flex-col space-y-1"
          >
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => handleAnchorClick(e, item.href)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-text-muted transition-colors hover:bg-bg-muted hover:text-text-primary"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 border-t border-border-hairline pt-3">
            <Link
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-cta-bg px-5 py-2.5 text-sm font-semibold text-cta-fg transition-colors hover:bg-cta-hover"
            >
              Connect with friends
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
