import dns from 'node:dns';
import net from 'node:net';

let configured = false;

/**
 * Node 22+ enables Happy Eyeballs (autoSelectFamily) by default.
 * On hosts where IPv6 outbound stalls, undici/fetch times out against
 * Privy JWKS and Supabase unless IPv4 is prioritized and autoSelectFamily is disabled.
 */
export function ensureIpv4Networking(): void {
  if (configured || typeof window !== 'undefined') return;
  configured = true;
  try {
    dns.setDefaultResultOrder('ipv4first');
  } catch {
    // Ignore on edge/non-Node runtimes
  }
  try {
    net.setDefaultAutoSelectFamily?.(false);
  } catch {
    // Ignore on runtimes without setDefaultAutoSelectFamily
  }
}
