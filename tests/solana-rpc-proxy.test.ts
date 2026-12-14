import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Solana RPC proxy route (/api/solana/rpc)', () => {
  const originalRpcUrl = process.env.SOLANA_RPC_URL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.resetModules();
    process.env.SOLANA_RPC_URL = 'https://mainnet.helius-rpc.com/?api-key=secret_key';
  });

  afterEach(() => {
    process.env.SOLANA_RPC_URL = originalRpcUrl;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('forwards allowed JSON-RPC calls to SOLANA_RPC_URL', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { value: { blockhash: '11111111111111111111111111111111' } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    global.fetch = mockFetch as unknown as typeof fetch;

    const { POST } = await import('@/app/api/solana/rpc/route');
    const req = new NextRequest('http://localhost:3000/api/solana/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '10.0.0.1',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getLatestBlockhash',
        params: [{ commitment: 'confirmed' }],
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.result.value.blockhash).toBe('11111111111111111111111111111111');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://mainnet.helius-rpc.com/?api-key=secret_key',
      expect.objectContaining({
        method: 'POST',
      })
    );
  });

  it('rejects disallowed RPC methods with 403', async () => {
    const mockFetch = vi.fn();
    global.fetch = mockFetch as unknown as typeof fetch;

    const { POST } = await import('@/app/api/solana/rpc/route');
    const req = new NextRequest('http://localhost:3000/api/solana/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '10.0.0.2',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'requestAirdrop',
        params: [],
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.error.code).toBe(-32601);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects invalid JSON-RPC requests with 400', async () => {
    const { POST } = await import('@/app/api/solana/rpc/route');
    const req = new NextRequest('http://localhost:3000/api/solana/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '10.0.0.3',
      },
      body: JSON.stringify({ method: 'getLatestBlockhash' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('returns 500 when SOLANA_RPC_URL is not configured', async () => {
    delete process.env.SOLANA_RPC_URL;
    const { POST } = await import('@/app/api/solana/rpc/route');
    const req = new NextRequest('http://localhost:3000/api/solana/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '10.0.0.4',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getLatestBlockhash',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
  });

  it('routes Privy browser HTTP RPC through /api/solana/rpc instead of public mainnet-beta', () => {
    const providersSource = fs.readFileSync(
      path.join(process.cwd(), 'components/shared/Providers.tsx'),
      'utf8'
    );
    expect(providersSource).toContain('/api/solana/rpc');
    expect(providersSource).not.toContain('https://api.mainnet-beta.solana.com');
  });
});
