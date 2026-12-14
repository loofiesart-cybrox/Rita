'use client';

import React from 'react';
import { PrivyProvider } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';
import { createSolanaRpc, createSolanaRpcSubscriptions } from '@solana/kit';
import { ThemeProvider, useTheme } from '@/components/shared/ThemeProvider';
import { ToastProvider } from '@/components/shared/ToastProvider';
import { RitaSessionProvider } from '@/hooks/useRitaSession';

const solanaConnectors = toSolanaWalletConnectors({
  shouldAutoConnect: true,
});

function getBrowserRpcUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/solana/rpc`;
  }
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || 'http://localhost:3000';
  return `${appUrl.replace(/\/+$/, '')}/api/solana/rpc`;
}

const PRIVY_NON_MINT_METADATA_ERROR_RE =
  /^Unable to fetch token metadata for [^:]+:(TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA|TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb|11111111111111111111111111111111|ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL)$/;

function PrivyWithTheme({
  appId,
  children,
}: {
  appId: string;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const solanaRpcs = React.useMemo(
    () => ({
      'solana:mainnet': {
        rpc: createSolanaRpc(getBrowserRpcUrl()),
        rpcSubscriptions: createSolanaRpcSubscriptions(
          'wss://api.mainnet-beta.solana.com'
        ),
      },
    }),
    []
  );

  // Privy's Solana transaction preview parser occasionally mistakes Solana program IDs
  // (e.g., Tokenkeg... in Jupiter V2 instructions) for SPL mints and logs a non-fatal
  // console.error, which triggers Next.js's dev error overlay.
  React.useEffect(() => {
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      if (
        typeof args[0] === 'string' &&
        PRIVY_NON_MINT_METADATA_ERROR_RE.test(args[0])
      ) {
        console.debug(...args);
        return;
      }
      originalError(...args);
    };
    return () => {
      console.error = originalError;
    };
  }, []);

  return (
    <PrivyProvider
      appId={appId}
      config={{
        appearance: {
          theme: theme === 'dark' ? 'dark' : 'light',
          accentColor: theme === 'dark' ? '#34A873' : '#1F8A5B',
          walletChainType: 'solana-only',
        },
        loginMethods: ['email', 'google'],
        solana: {
          rpcs: solanaRpcs,
        },
        embeddedWallets: {
          solana: {
            createOnLogin: 'users-without-wallets',
          },
        },
        externalWallets: {
          solana: {
            connectors: solanaConnectors,
          },
        },
      }}
    >
      <RitaSessionProvider privyConfigured={true}>{children}</RitaSessionProvider>
    </PrivyProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() || '';
  const privyConfigured = Boolean(privyAppId);

  if (!privyConfigured) {
    return (
      <ThemeProvider>
        <ToastProvider>
          <RitaSessionProvider privyConfigured={false}>
            {children}
          </RitaSessionProvider>
        </ToastProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        <PrivyWithTheme appId={privyAppId}>{children}</PrivyWithTheme>
      </ToastProvider>
    </ThemeProvider>
  );
}
