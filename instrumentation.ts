export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureIpv4Networking } = await import('@/lib/network/ipv4');
    ensureIpv4Networking();
  }
}
