'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useRitaSession } from '@/hooks/useRitaSession';

/**
 * Redirects already-authenticated users straight into the app
 * while leaving signed-out visitors and search crawlers on `/`.
 */
export function HomeSessionRedirect() {
  const router = useRouter();
  const {
    privyConfigured,
    ready,
    authenticated,
    loadingProfile,
    onboarded,
    needsOnboarding,
    syncError,
  } = useRitaSession();

  useEffect(() => {
    if (!privyConfigured || !ready || loadingProfile || !authenticated) return;
    if (onboarded) {
      router.replace('/chats');
    } else if (needsOnboarding && !syncError) {
      router.replace('/onboarding');
    }
  }, [
    privyConfigured,
    ready,
    authenticated,
    loadingProfile,
    onboarded,
    needsOnboarding,
    syncError,
    router,
  ]);

  return null;
}
