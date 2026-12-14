'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useCreateWallet, useWallets } from '@privy-io/react-auth/solana';
import { ApiFetchError, apiFetch, resolveFreshToken } from '@/lib/auth/fetch';
import { getSupabaseBrowser } from '@/lib/database/browser';
import { useToast } from '@/components/shared/ToastProvider';
import type { Profile, WalletRecord } from '@/types';

interface RitaSessionContextValue {
  privyConfigured: boolean;
  ready: boolean;
  walletsReady: boolean;
  authenticated: boolean;
  loadingProfile: boolean;
  onboarded: boolean;
  needsOnboarding: boolean;
  syncError: string | null;
  profile: Profile | null;
  wallet: WalletRecord | null;
  embeddedWalletAddress: string | null;
  getAccessToken: () => Promise<string | null>;
  login: () => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  updateProfileLocal: (patch: Partial<Profile>) => void;
}

const RitaSessionContext = createContext<RitaSessionContextValue>({
  privyConfigured: false,
  ready: true,
  walletsReady: true,
  authenticated: false,
  loadingProfile: false,
  onboarded: false,
  needsOnboarding: false,
  syncError: null,
  profile: null,
  wallet: null,
  embeddedWalletAddress: null,
  getAccessToken: async () => null,
  login: () => {},
  logout: async () => {},
  refreshSession: async () => {},
  updateProfileLocal: () => {},
});

export function RitaSessionProvider({
  children,
  privyConfigured,
}: {
  children: React.ReactNode;
  privyConfigured: boolean;
}) {
  if (!privyConfigured) {
    return (
      <RitaSessionContext.Provider
        value={{
          privyConfigured: false,
          ready: true,
          walletsReady: true,
          authenticated: false,
          loadingProfile: false,
          onboarded: false,
          needsOnboarding: false,
          syncError: null,
          profile: null,
          wallet: null,
          embeddedWalletAddress: null,
          getAccessToken: async () => null,
          login: () => {},
          logout: async () => {},
          refreshSession: async () => {},
          updateProfileLocal: () => {},
        }}
      >
        {children}
      </RitaSessionContext.Provider>
    );
  }

  return <RitaPrivySessionInner>{children}</RitaPrivySessionInner>;
}

function RitaPrivySessionInner({ children }: { children: React.ReactNode }) {
  const { ready, authenticated, user, login, logout, getAccessToken } =
    usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { toast } = useToast();

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [onboarded, setOnboarded] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [walletProvisioned, setWalletProvisioned] = useState(false);
  const walletCreateAttemptedRef = useRef(false);

  // Locate Privy embedded Solana wallet strictly from useWallets() or user.linkedAccounts
  const linkedSolanaAccount =
    user?.linkedAccounts?.find(
      (acc) =>
        acc.type === 'wallet' &&
        'walletClientType' in acc &&
        acc.walletClientType === 'privy' &&
        'chainType' in acc &&
        acc.chainType === 'solana' &&
        'address' in acc
    ) ||
    user?.linkedAccounts?.find(
      (acc) =>
        acc.type === 'wallet' &&
        'chainType' in acc &&
        acc.chainType === 'solana' &&
        'address' in acc
    );
  const linkedSolanaAddress =
    linkedSolanaAccount && 'address' in linkedSolanaAccount
      ? String(linkedSolanaAccount.address)
      : null;

  const embeddedWallet = wallets[0] || null;
  const embeddedWalletAddress =
    embeddedWallet?.address ||
    linkedSolanaAddress ||
    wallet?.public_address ||
    null;

  // Step 1: Wait for Privy auth + Solana wallet readiness; provision embedded wallet if absent
  useEffect(() => {
    if (!ready || !authenticated) {
      walletCreateAttemptedRef.current = false;
      return;
    }
    if (!walletsReady) return;

    if (embeddedWalletAddress) {
      Promise.resolve().then(() => setWalletProvisioned(true));
      return;
    }

    if (!walletCreateAttemptedRef.current) {
      walletCreateAttemptedRef.current = true;
      createWallet()
        .catch(() => {
          // May already be provisioning via createOnLogin
        })
        .finally(() => {
          setWalletProvisioned(true);
        });
    }
  }, [
    ready,
    authenticated,
    walletsReady,
    embeddedWalletAddress,
    createWallet,
  ]);

  const isWalletReadyForSync =
    !authenticated ||
    (walletsReady && (Boolean(embeddedWalletAddress) || walletProvisioned));

  // Step 2: Sync with Supabase only when ready, authenticated, wallet ready, and token exists
  const syncNow = useCallback(async () => {
    if (!ready) return;
    if (!authenticated) {
      setProfile(null);
      setWallet(null);
      setOnboarded(false);
      setNeedsOnboarding(false);
      setSyncError(null);
      setWalletProvisioned(false);
      setLoadingProfile(false);
      return;
    }

    if (!isWalletReadyForSync) return;

    setLoadingProfile(true);
    try {
      const token = await resolveFreshToken(getAccessToken);

      if (!token) {
        setProfile(null);
        setWallet(null);
        setOnboarded(false);
        setNeedsOnboarding(false);
        setSyncError(
          'Your login session token could not be refreshed. Please retry or sign in again.'
        );
        return;
      }

      const res = await apiFetch<{
        exists?: boolean;
        onboarded: boolean;
        profile: Profile | null;
        wallet: WalletRecord | null;
      }>('/api/auth/sync', getAccessToken);

      if (res.onboarded && res.profile && res.exists !== false) {
        setProfile(res.profile);
        setWallet(res.wallet);
        setOnboarded(true);
        setNeedsOnboarding(false);
        setSyncError(null);
      } else {
        setProfile(null);
        setWallet(null);
        setOnboarded(false);
        setNeedsOnboarding(true);
        setSyncError(null);
      }
    } catch (err) {
      if (err instanceof ApiFetchError && err.status === 404) {
        setProfile(null);
        setWallet(null);
        setOnboarded(false);
        setNeedsOnboarding(true);
        setSyncError(null);
      } else {
        // Never treat 401/500/network errors as missing-profile onboarding
        setProfile(null);
        setWallet(null);
        setOnboarded(false);
        setNeedsOnboarding(false);
        setSyncError(
          err instanceof Error ? err.message : 'Unable to verify your session'
        );
      }
    } finally {
      setLoadingProfile(false);
    }
  }, [ready, authenticated, isWalletReadyForSync, getAccessToken]);

  const refreshSession = useCallback(async () => {
    setLoadingProfile(true);
    setSyncError(null);
    await syncNow();
  }, [syncNow]);

  const handleLogout = useCallback(async () => {
    setProfile(null);
    setWallet(null);
    setOnboarded(false);
    setNeedsOnboarding(false);
    setSyncError(null);
    setWalletProvisioned(false);
    setLoadingProfile(false);
    await logout();
  }, [logout]);

  const updateProfileLocal = useCallback((patch: Partial<Profile>) => {
    setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  useEffect(() => {
    let active = true;
    if (!ready || !isWalletReadyForSync) return;
    Promise.resolve().then(() => {
      if (active) void syncNow();
    });
    return () => {
      active = false;
    };
  }, [ready, isWalletReadyForSync, syncNow]);

  // Global private Realtime listener for incoming P2P payment toasts
  useEffect(() => {
    if (!profile?.id) return;
    const supabase = getSupabaseBrowser();
    if (!supabase) return;

    const channel = supabase
      .channel(`user:${profile.id}`)
      .on('broadcast', { event: 'incoming_payment' }, ({ payload }) => {
        const p = payload as {
          amount?: string;
          symbol?: string;
          fromUsername?: string;
        };
        toast({
          variant: 'success',
          title: `Received ${p.amount || ''} ${p.symbol || ''}`,
          description: p.fromUsername
            ? `From @${p.fromUsername}`
            : 'Verified on Solana Mainnet',
        });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, toast]);

  return (
    <RitaSessionContext.Provider
      value={{
        privyConfigured: true,
        ready,
        walletsReady,
        authenticated,
        loadingProfile,
        onboarded,
        needsOnboarding,
        syncError,
        profile,
        wallet,
        embeddedWalletAddress,
        getAccessToken,
        login,
        logout: handleLogout,
        refreshSession,
        updateProfileLocal,
      }}
    >
      {children}
    </RitaSessionContext.Provider>
  );
}

export function useRitaSession() {
  return useContext(RitaSessionContext);
}
