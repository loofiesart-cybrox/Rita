'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Lock, X } from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';

interface PrivateDepositSheetProps {
  open: boolean;
  onClose: () => void;
}

export function PrivateDepositSheet({ open, onClose }: PrivateDepositSheetProps) {
  const { wallet, embeddedWalletAddress } = useRitaSession();
  const address = wallet?.public_address || embeddedWalletAddress || null;

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !address) return;
    let cancelled = false;
    QRCode.toDataURL(address, {
      width: 220,
      margin: 2,
      color: { dark: '#181A19', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, address]);

  if (!open) return null;

  const handleCopyAddress = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleClose = () => {
    setCopied(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center md:items-center md:p-4">
      <div
        className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Deposit to your Rita wallet"
        className="relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-border-hairline bg-bg-surface shadow-xl md:max-w-sm md:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-border-hairline px-5 py-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              <Lock className="h-3 w-3" />
              Only visible to you
            </span>
            <h2 className="text-base font-semibold text-text-primary">
              Deposit to Your Rita Wallet
            </h2>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
            aria-label="Close deposit sheet"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
          {!address ? (
            <div className="rounded-2xl border border-border-hairline bg-bg-primary p-4 text-xs text-text-muted">
              Your embedded Solana wallet is still provisioning. Please wait a
              moment and try again.
            </div>
          ) : (
            <>
              <p className="text-xs text-text-muted">
                Send SOL or SPL tokens (USDC, BONK, JUP) on Solana
              </p>

              {qrDataUrl ? (
                <div className="mx-auto inline-block rounded-2xl border border-border-hairline bg-white p-3">
                  <img
                    src={qrDataUrl}
                    alt="Solana wallet deposit QR code"
                    className="h-44 w-44"
                  />
                </div>
              ) : (
                <div className="mx-auto h-48 w-48 animate-pulse rounded-2xl border border-border-hairline bg-bg-muted" />
              )}

              <div className="rounded-2xl border border-border-hairline bg-bg-primary p-3.5 text-left">
                <p className="break-all text-center font-mono text-xs text-text-primary">
                  {address}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyAddress()}
                  className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Address copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy address</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
