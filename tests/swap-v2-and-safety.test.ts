import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_SOL_MINT, USDC_MINT } from '@/lib/constants/tokens';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const TAKER_ADDRESS = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const FEE_PAYER_ADDRESS = 'JUPfeePayer11111111111111111111111111111111';

const mockState = vi.hoisted(() => ({
  profile: {
    id: '11111111-1111-4111-8111-111111111111',
    privy_user_id: 'did:privy:swap_v2_test_user',
    username: 'swap_tester',
    display_name: 'Swap Tester',
    avatar_color: '#1F8A5B',
    biography: '',
    created_at: new Date().toISOString(),
  },
  wallet: {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: '11111111-1111-4111-8111-111111111111',
    provider: 'privy',
    provider_wallet_id: 'pw_swap_test',
    public_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
    network: 'solana-mainnet',
    created_at: new Date().toISOString(),
  },
}));

vi.mock('@/services/privy/server', () => ({
  verifyPrivyAccessToken: vi.fn(async () => ({
    privyUserId: mockState.profile.privy_user_id,
  })),
}));

vi.mock('@/lib/database/supabase', () => ({
  getSupabaseAdmin: vi.fn(() => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === 'profiles') return { data: mockState.profile, error: null };
            if (table === 'wallets') return { data: mockState.wallet, error: null };
            return { data: null, error: null };
          },
        }),
      }),
    }),
  })),
}));

describe('Jupiter Swap V2 proxy routes & pre-sign token safety checks', () => {
  const originalJupiterKey = process.env.JUPITER_API_KEY;

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    process.env.JUPITER_API_KEY = 'test-jupiter-api-key';
  });

  afterEach(() => {
    if (originalJupiterKey === undefined) {
      delete process.env.JUPITER_API_KEY;
    } else {
      process.env.JUPITER_API_KEY = originalJupiterKey;
    }
  });

  it('returns 503 with clear config message when JUPITER_API_KEY is missing on /api/swap/order and /api/swap/execute', async () => {
    delete process.env.JUPITER_API_KEY;

    const { POST: orderPost } = await import('@/app/api/swap/order/route');
    const orderReq = new Request('http://localhost/api/swap/order', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputMint: USDC_MINT,
        outputMint: BONK_MINT,
        amount: '10000000',
      }),
    });
    const orderRes = await orderPost(orderReq);
    expect(orderRes.status).toBe(503);
    const orderJson = await orderRes.json();
    expect(orderJson.error).toBe('Jupiter API key not configured');

    const { POST: execPost } = await import('@/app/api/swap/execute/route');
    const execReq = new Request('http://localhost/api/swap/execute', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        signedTransaction: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        requestId: 'req_123',
      }),
    });
    const execRes = await execPost(execReq);
    expect(execRes.status).toBe(503);
    const execJson = await execRes.json();
    expect(execJson.error).toBe('Jupiter API key not configured');
  });

  it('proxies /api/swap/order with x-api-key, minimal params, gasless detection, and token safety flags', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      expect(headers['x-api-key']).toBe('test-jupiter-api-key');

      if (url.startsWith('https://api.jup.ag/swap/v2/order')) {
        const parsed = new URL(url);
        expect(parsed.searchParams.get('inputMint')).toBe(USDC_MINT);
        expect(parsed.searchParams.get('outputMint')).toBe(BONK_MINT);
        expect(parsed.searchParams.get('amount')).toBe('10000000');
        expect(parsed.searchParams.get('taker')).toBe(TAKER_ADDRESS);
        // Must NOT pass restricted overrides
        expect(parsed.searchParams.has('maxSupportedTransactionVersion')).toBe(false);
        expect(parsed.searchParams.has('slippageBps')).toBe(false);
        expect(parsed.searchParams.has('priorityFeeLamports')).toBe(false);
        expect(parsed.searchParams.has('excludeRouters')).toBe(false);

        return new Response(
          JSON.stringify({
            requestId: 'req_gasless_1',
            inputMint: USDC_MINT,
            outputMint: BONK_MINT,
            inAmount: '10000000',
            outAmount: '50000000000',
            otherAmountThreshold: '49500000000',
            swapMode: 'ExactIn',
            slippageBps: 50,
            priceImpactPct: '3.5',
            transaction: 'AQAAAA==',
            signatureFeePayer: FEE_PAYER_ADDRESS,
            routePlan: [],
          }),
          { status: 200 }
        );
      }

      if (url.startsWith('https://api.jup.ag/tokens/v2/search')) {
        return new Response(
          JSON.stringify([
            {
              id: BONK_MINT,
              symbol: 'BONK',
              isVerified: false,
              organicScore: 22,
              audit: {
                mintAuthorityDisabled: true,
                freezeAuthorityDisabled: false,
                topHoldersPercentage: 45.2,
                isSus: true,
              },
            },
          ]),
          { status: 200 }
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { POST } = await import('@/app/api/swap/order/route');
    const req = new Request('http://localhost/api/swap/order', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputMint: USDC_MINT,
        outputMint: BONK_MINT,
        amount: '10000000',
        taker: TAKER_ADDRESS,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasTransaction).toBe(true);
    expect(body.isGasless).toBe(true);
    expect(body.mappedError).toBeNull();
    expect(body.tokenSafety).toMatchObject({
      mint: BONK_MINT,
      isVerified: false,
      organicScore: 22,
      hasRiskFlag: true,
      audit: {
        mintAuthorityDisabled: true,
        freezeAuthorityDisabled: false,
        topHoldersPercentage: 45.2,
        isSus: true,
      },
    });
    expect(body.tokenSafety.warnings.length).toBeGreaterThanOrEqual(5);
  });

  it('maps empty order.transaction errorCode 1, 2, 3 and degrades gracefully on token metadata failure', async () => {
    for (const [code, expectedMessage] of [
      [1, 'Insufficient token balance'],
      [2, 'Not enough SOL for network fees'],
      [3, 'Add a small amount of SOL or swap ~$10+ for gasless execution'],
    ] as const) {
      vi.resetModules();
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://api.jup.ag/swap/v2/order')) {
          return new Response(
            JSON.stringify({
              requestId: `req_err_${code}`,
              inputMint: USDC_MINT,
              outputMint: BONK_MINT,
              inAmount: '5000000',
              outAmount: '25000000000',
              otherAmountThreshold: '24500000000',
              swapMode: 'ExactIn',
              slippageBps: 50,
              priceImpactPct: '0.1',
              transaction: '',
              errorCode: code,
              errorMessage: 'Cannot construct tx',
              routePlan: [],
            }),
            { status: 200 }
          );
        }
        // Simulate metadata timeout/failure
        throw new Error('Metadata service timeout');
      });
      vi.stubGlobal('fetch', fetchMock);

      const { POST } = await import('@/app/api/swap/order/route');
      const req = new Request('http://localhost/api/swap/order', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputMint: USDC_MINT,
          outputMint: BONK_MINT,
          amount: '5000000',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.hasTransaction).toBe(false);
      expect(body.mappedError).toEqual({
        message: expectedMessage,
        needsDeposit: true,
      });
      // Degraded gracefully without blocking
      expect(body.tokenSafety).toBeNull();
    }
  });

  it('surfaces /api/swap/execute expired quote failure codes (-1, -1005, -2003) cleanly', async () => {
    for (const code of [-1, -1005, -2003]) {
      vi.resetModules();
      const fetchMock = vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: 'Failed',
            code,
            error: 'Transaction expired',
          }),
          { status: 400 }
        )
      );
      vi.stubGlobal('fetch', fetchMock);

      const { POST } = await import('@/app/api/swap/execute/route');
      const req = new Request('http://localhost/api/swap/execute', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          signedTransaction: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          requestId: 'req_expired',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.status).toBe('expired');
      expect(body.expired).toBe(true);
      expect(body.code).toBe(code);
      expect(body.errorMessage).toBe('Quote expired — refresh quote');
    }
  });

  it('rejects mismatched taker address on /api/swap/order with 403', async () => {
    const { POST } = await import('@/app/api/swap/order/route');
    const req = new Request('http://localhost/api/swap/order', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputMint: NATIVE_SOL_MINT,
        outputMint: BONK_MINT,
        amount: '100000000',
        taker: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});
