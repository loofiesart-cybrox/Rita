import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rate-limit';

const ALLOWED_SOLANA_RPC_METHODS = new Set([
  'getAccountInfo',
  'getBalance',
  'getBlockHeight',
  'getEpochInfo',
  'getFeeForMessage',
  'getGenesisHash',
  'getHealth',
  'getLatestBlockhash',
  'getMinimumBalanceForRentExemption',
  'getMultipleAccounts',
  'getRecentPrioritizationFees',
  'getSignatureStatuses',
  'getSlot',
  'getTokenAccountBalance',
  'getTokenAccountsByOwner',
  'getTransaction',
  'getVersion',
  'isBlockhashValid',
  'sendTransaction',
  'simulateTransaction',
]);

interface JsonRpcPayload {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

function isValidRpcCall(item: unknown): item is JsonRpcPayload {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const record = item as JsonRpcPayload;
  return (
    record.jsonrpc === '2.0' &&
    typeof record.method === 'string' &&
    record.method.length > 0
  );
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'unknown';

  const rate = checkRateLimit(`solana-rpc:${ip}`, 120, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32005, message: 'Rate limit exceeded' },
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rpcUrl = process.env.SOLANA_RPC_URL?.trim();
  if (!rpcUrl) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Solana RPC is not configured' },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const calls = Array.isArray(payload) ? payload : [payload];
  if (calls.length === 0 || calls.length > 20) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  for (const call of calls) {
    if (!isValidRpcCall(call)) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request' },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (!ALLOWED_SOLANA_RPC_METHODS.has(call.method as string)) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: call.id ?? null,
          error: {
            code: -32601,
            message: `Method not allowed: ${String(call.method)}`,
          },
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  let lastUpstreamErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const upstream = await fetch(rpcUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });

      if (
        (upstream.status === 502 ||
          upstream.status === 503 ||
          upstream.status === 504) &&
        attempt === 0
      ) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      const text = await upstream.text();
      return new NextResponse(text, {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      lastUpstreamErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
    }
  }

  console.error(
    '[Solana RPC Proxy] Upstream failed:',
    lastUpstreamErr instanceof Error ? lastUpstreamErr.message : 'unknown'
  );
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32603, message: 'Upstream Solana RPC request failed' },
    },
    { status: 502, headers: { 'Cache-Control': 'no-store' } }
  );
}
