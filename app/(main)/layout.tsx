import type { ReactNode } from 'react';

// These pages depend on the authenticated Privy session and load protected
// APIs from the browser. Keep them out of the static instant prerender path.
export const instant = false;

export default function MainLayout({ children }: { children: ReactNode }) {
  return children;
}
